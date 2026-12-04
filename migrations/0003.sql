-- 0003: Forge mint wallet. One funding ever. Proof secrets, quote ids and blinding data are
-- AES-GCM sealed by the Worker before any mint call; this schema only holds amounts and states.
-- Every balance movement happens in a trigger on a guarded state transition, so it runs exactly once.

CREATE TABLE wallet_keysets(
  id TEXT PRIMARY KEY NOT NULL,
  unit TEXT NOT NULL CHECK(unit='sat'),
  input_fee_ppk INTEGER NOT NULL CHECK(typeof(input_fee_ppk)='integer' AND input_fee_ppk BETWEEN 0 AND 1000),
  keys TEXT NOT NULL,
  added INTEGER NOT NULL
);
CREATE TRIGGER wallet_keyset_frozen BEFORE UPDATE ON wallet_keysets BEGIN SELECT RAISE(ABORT,'immutable keyset'); END;
CREATE TRIGGER wallet_keyset_kept BEFORE DELETE ON wallet_keysets BEGIN SELECT RAISE(ABORT,'immutable keyset'); END;

-- Funding: one live row (open, minting or funded). An unpaid quote may expire; a funded row is permanent.
CREATE TABLE wallet_funding(
  id TEXT PRIMARY KEY NOT NULL,
  live INTEGER UNIQUE CHECK(live IS NULL OR live=1),
  status TEXT NOT NULL CHECK(status IN ('open','expired','minting','funded')),
  amount INTEGER NOT NULL CHECK(amount=1000),
  quote_enc TEXT NOT NULL,
  invoice TEXT NOT NULL UNIQUE,
  payment_hash TEXT NOT NULL UNIQUE,
  expiry INTEGER,
  outputs_enc TEXT,
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  CHECK((status='expired')=(live IS NULL)),
  CHECK((status IN ('minting','funded'))=(outputs_enc IS NOT NULL))
);
CREATE TRIGGER wallet_funding_once BEFORE INSERT ON wallet_funding BEGIN
  SELECT CASE WHEN NEW.status IS NOT 'open' OR NEW.live IS NOT 1 OR NEW.outputs_enc IS NOT NULL
    OR EXISTS(SELECT 1 FROM wallet_funding WHERE status IN ('minting','funded'))
  THEN RAISE(ABORT,'funding once') END;
END;
CREATE TRIGGER wallet_funding_flow BEFORE UPDATE ON wallet_funding BEGIN
  SELECT CASE WHEN NEW.id IS NOT OLD.id OR NEW.amount IS NOT OLD.amount OR NEW.quote_enc IS NOT OLD.quote_enc
    OR NEW.invoice IS NOT OLD.invoice OR NEW.payment_hash IS NOT OLD.payment_hash OR NEW.expiry IS NOT OLD.expiry
    OR NEW.created IS NOT OLD.created
    OR (OLD.outputs_enc IS NOT NULL AND NEW.outputs_enc IS NOT OLD.outputs_enc)
    OR NOT ((OLD.status='open' AND NEW.status='expired')
         OR (OLD.status='open' AND NEW.status='minting')
         OR (OLD.status='minting' AND NEW.status='funded'))
  THEN RAISE(ABORT,'funding transition') END;
END;
CREATE TRIGGER wallet_funding_kept BEFORE DELETE ON wallet_funding BEGIN SELECT RAISE(ABORT,'funding kept'); END;

-- Fee pool: the part of the funding not promised to missions. Only fees are ever paid from it.
CREATE TABLE wallet_pool(
  id INTEGER PRIMARY KEY CHECK(id=1),
  fees INTEGER NOT NULL CHECK(typeof(fees)='integer' AND fees>=0)
);
CREATE TRIGGER wallet_pool_once BEFORE INSERT ON wallet_pool
  WHEN NOT EXISTS(SELECT 1 FROM wallet_funding WHERE status='funded')
BEGIN SELECT RAISE(ABORT,'pool needs funding'); END;
CREATE TRIGGER wallet_pool_kept BEFORE DELETE ON wallet_pool BEGIN SELECT RAISE(ABORT,'pool kept'); END;

-- Payouts. fee_hold = input_sum - amount is the most the wallet can lose on this payout; it leaves the
-- fee pool at reservation and is also charged, permanently, to the lifetime cap (network_fee_reserves).
CREATE TABLE wallet_payouts(
  id TEXT PRIMARY KEY NOT NULL,
  worker TEXT NOT NULL REFERENCES workers(id),
  amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND amount>0 AND amount<=10000),
  input_sum INTEGER NOT NULL CHECK(typeof(input_sum)='integer'),
  input_count INTEGER NOT NULL CHECK(typeof(input_count)='integer' AND input_count BETWEEN 1 AND 100),
  fee_hold INTEGER NOT NULL CHECK(typeof(fee_hold)='integer' AND fee_hold>=0 AND fee_hold<=64 AND fee_hold=input_sum-amount),
  change INTEGER CHECK(change IS NULL OR (typeof(change)='integer' AND change>=0 AND change<=fee_hold)),
  payment_hash TEXT NOT NULL UNIQUE,
  invoice_hash TEXT NOT NULL UNIQUE,
  quote_hash TEXT NOT NULL UNIQUE,
  quote_enc TEXT NOT NULL,
  blanks_enc TEXT NOT NULL,
  expiry INTEGER NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('new','reserved','pending','paid','failed','frozen')),
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  CHECK((state='paid')=(change IS NOT NULL))
);
-- One payout in flight per worker. A frozen payout keeps blocking until someone resolves it by hand.
CREATE UNIQUE INDEX wallet_one_open_payout ON wallet_payouts(worker) WHERE state IN ('new','reserved','pending','frozen');
CREATE INDEX wallet_payouts_by_worker ON wallet_payouts(worker,created);

CREATE VIEW wallet_available AS SELECT workers.id AS worker,
  COALESCE((SELECT SUM(s.amount) FROM submissions s WHERE s.worker=workers.id AND s.state='accepted'),0)
  - COALESCE((SELECT SUM(p.amount) FROM wallet_payouts p WHERE p.worker=workers.id AND p.state!='failed'),0) AS sats
  FROM workers;

CREATE TABLE wallet_proofs(
  y TEXT PRIMARY KEY NOT NULL CHECK(length(y)=66),
  keyset TEXT NOT NULL REFERENCES wallet_keysets(id),
  amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND amount>0 AND (amount&(amount-1))=0),
  enc TEXT NOT NULL,
  origin TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'unspent' CHECK(state IN ('unspent','reserved','spent')),
  payout TEXT REFERENCES wallet_payouts(id),
  CHECK((state='unspent')=(payout IS NULL))
);
CREATE INDEX wallet_proofs_by_state ON wallet_proofs(state,amount);
CREATE INDEX wallet_proofs_by_payout ON wallet_proofs(payout);
CREATE INDEX wallet_proofs_by_origin ON wallet_proofs(origin);

-- Proofs enter only from the minting funding row or as change of an open payout.
CREATE TRIGGER wallet_proof_issue BEFORE INSERT ON wallet_proofs BEGIN
  SELECT CASE WHEN NEW.state IS NOT 'unspent' OR NEW.payout IS NOT NULL OR NOT (
      EXISTS(SELECT 1 FROM wallet_funding WHERE id=NEW.origin AND status='minting')
      OR EXISTS(SELECT 1 FROM wallet_payouts WHERE id=NEW.origin AND state IN ('reserved','pending')))
  THEN RAISE(ABORT,'proof origin') END;
END;
CREATE TRIGGER wallet_proof_flow BEFORE UPDATE ON wallet_proofs BEGIN
  SELECT CASE WHEN NEW.y IS NOT OLD.y OR NEW.keyset IS NOT OLD.keyset OR NEW.amount IS NOT OLD.amount
    OR NEW.enc IS NOT OLD.enc OR NEW.origin IS NOT OLD.origin
    OR NOT ((OLD.state='unspent' AND NEW.state='reserved' AND NEW.payout IS NOT NULL
             AND (SELECT state FROM wallet_payouts WHERE id=NEW.payout) IS 'new')
         OR (OLD.state='reserved' AND NEW.state='spent' AND NEW.payout IS OLD.payout
             AND (SELECT state FROM wallet_payouts WHERE id=OLD.payout) IS 'paid')
         OR (OLD.state='reserved' AND NEW.state='unspent' AND NEW.payout IS NULL
             AND (SELECT state FROM wallet_payouts WHERE id=OLD.payout) IS 'failed'))
  THEN RAISE(ABORT,'proof transition') END;
END;
CREATE TRIGGER wallet_proof_kept BEFORE DELETE ON wallet_proofs BEGIN SELECT RAISE(ABORT,'proof kept'); END;

-- Funding credit: exactly once, in the same transaction as the 1000 sats of proofs.
CREATE TRIGGER wallet_funding_credit AFTER UPDATE OF status ON wallet_funding
  WHEN OLD.status='minting' AND NEW.status='funded'
BEGIN
  SELECT CASE WHEN (SELECT COALESCE(SUM(amount),0) FROM wallet_proofs WHERE origin=NEW.id AND state='unspent') IS NOT NEW.amount
    OR (SELECT count(*) FROM missions WHERE id IN ('place','book','nuance')) IS NOT 3
  THEN RAISE(ABORT,'funding mismatch') END;
  UPDATE missions SET budget=budget+500 WHERE id='place';
  UPDATE missions SET budget=budget+200 WHERE id='book';
  UPDATE missions SET budget=budget+120 WHERE id='nuance';
  INSERT INTO wallet_pool(id,fees) VALUES(1,180);
END;

CREATE TRIGGER wallet_payout_reserve BEFORE INSERT ON wallet_payouts BEGIN
  SELECT CASE WHEN NEW.state IS NOT 'new' OR NEW.change IS NOT NULL
    OR NOT EXISTS(SELECT 1 FROM wallet_funding WHERE status='funded')
    OR NOT EXISTS(SELECT 1 FROM submissions WHERE worker=NEW.worker AND state='accepted')
    OR NEW.amount > COALESCE((SELECT sats FROM wallet_available WHERE worker=NEW.worker),0)
    OR NEW.fee_hold > COALESCE((SELECT fees FROM wallet_pool WHERE id=1),-1)
  THEN RAISE(ABORT,'payout not covered') END;
END;
CREATE TRIGGER wallet_payout_hold AFTER INSERT ON wallet_payouts BEGIN
  UPDATE wallet_pool SET fees=fees-NEW.fee_hold WHERE id=1;
  INSERT INTO network_fee_reserves(payment,sats) VALUES('wallet:'||NEW.id,NEW.fee_hold);
END;
CREATE TRIGGER wallet_payout_flow BEFORE UPDATE ON wallet_payouts BEGIN
  SELECT CASE WHEN NEW.id IS NOT OLD.id OR NEW.worker IS NOT OLD.worker OR NEW.amount IS NOT OLD.amount
    OR NEW.input_sum IS NOT OLD.input_sum OR NEW.input_count IS NOT OLD.input_count OR NEW.fee_hold IS NOT OLD.fee_hold
    OR NEW.payment_hash IS NOT OLD.payment_hash OR NEW.invoice_hash IS NOT OLD.invoice_hash
    OR NEW.quote_hash IS NOT OLD.quote_hash OR NEW.quote_enc IS NOT OLD.quote_enc OR NEW.blanks_enc IS NOT OLD.blanks_enc
    OR NEW.expiry IS NOT OLD.expiry OR NEW.created IS NOT OLD.created
    OR (OLD.change IS NOT NULL AND NEW.change IS NOT OLD.change)
    OR NOT ((OLD.state='new' AND NEW.state='reserved')
         OR (OLD.state='reserved' AND NEW.state IN ('pending','paid','failed','frozen'))
         OR (OLD.state='pending' AND NEW.state IN ('pending','paid','failed','frozen')))
  THEN RAISE(ABORT,'payout transition') END;
  SELECT CASE WHEN OLD.state='new' AND NEW.state='reserved' AND (
      (SELECT COALESCE(SUM(amount),0) FROM wallet_proofs WHERE payout=NEW.id AND state='reserved') IS NOT NEW.input_sum
      OR (SELECT count(*) FROM wallet_proofs WHERE payout=NEW.id AND state='reserved') IS NOT NEW.input_count
      OR NOT EXISTS(SELECT 1 FROM network_fee_reserves WHERE payment='wallet:'||NEW.id AND sats=NEW.fee_hold))
  THEN RAISE(ABORT,'payout inputs') END;
  SELECT CASE WHEN NEW.state='paid' AND OLD.state!='paid'
      AND (SELECT COALESCE(SUM(amount),0) FROM wallet_proofs WHERE origin=NEW.id) IS NOT NEW.change
  THEN RAISE(ABORT,'payout change') END;
  SELECT CASE WHEN NEW.state='failed' AND EXISTS(SELECT 1 FROM wallet_proofs WHERE origin=NEW.id)
  THEN RAISE(ABORT,'payout change') END;
END;
CREATE TRIGGER wallet_payout_paid AFTER UPDATE OF state ON wallet_payouts
  WHEN NEW.state='paid' AND OLD.state!='paid'
BEGIN
  UPDATE wallet_proofs SET state='spent' WHERE payout=NEW.id AND state='reserved';
  UPDATE wallet_pool SET fees=fees+NEW.change WHERE id=1;
END;
CREATE TRIGGER wallet_payout_failed AFTER UPDATE OF state ON wallet_payouts
  WHEN NEW.state='failed' AND OLD.state!='failed'
BEGIN
  UPDATE wallet_proofs SET state='unspent', payout=NULL WHERE payout=NEW.id AND state='reserved';
  UPDATE wallet_pool SET fees=fees+NEW.fee_hold WHERE id=1;
END;
CREATE TRIGGER wallet_payout_kept BEFORE DELETE ON wallet_payouts BEGIN SELECT RAISE(ABORT,'payout kept'); END;
