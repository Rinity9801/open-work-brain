-- The legacy ceiling remains in effect until an operator activates the immutable USD snapshot.
CREATE TABLE wallet_limits(
 id INTEGER PRIMARY KEY CHECK(id=1), activated INTEGER NOT NULL,
 coin_cents INTEGER NOT NULL CHECK(coin_cents BETWEEN 100000 AND 10000000000),
 kraken_cents INTEGER NOT NULL CHECK(kraken_cents BETWEEN 100000 AND 10000000000),
 coin_at INTEGER NOT NULL, kraken_at INTEGER NOT NULL,
 cap INTEGER NOT NULL CHECK(cap=20000000000000/(coin_cents+kraken_cents)),
 CHECK(abs(coin_cents-kraken_cents)*100<=min(coin_cents,kraken_cents)),
 CHECK(activated-coin_at BETWEEN -5000 AND 120000 AND activated-kraken_at BETWEEN -5000 AND 120000)
);
CREATE TRIGGER wallet_limit_frozen BEFORE UPDATE ON wallet_limits BEGIN SELECT RAISE(ABORT,'immutable lifetime cap'); END;
CREATE TRIGGER wallet_limit_kept BEFORE DELETE ON wallet_limits BEGIN SELECT RAISE(ABORT,'immutable lifetime cap'); END;
CREATE VIEW lifetime_limit AS SELECT coalesce((SELECT cap FROM wallet_limits WHERE id=1),10000) AS sats;

CREATE TABLE campaign_quote(
 id INTEGER PRIMARY KEY CHECK(id=1), created INTEGER NOT NULL, coin_at INTEGER NOT NULL, kraken_at INTEGER NOT NULL,
 coin_cents INTEGER NOT NULL CHECK(coin_cents BETWEEN 100000 AND 10000000000),
 kraken_cents INTEGER NOT NULL CHECK(kraken_cents BETWEEN 100000 AND 10000000000),
 unit_sats INTEGER NOT NULL CHECK(unit_sats=(20000000000+coin_cents+kraken_cents-1)/(coin_cents+kraken_cents)),
 total_sats INTEGER NOT NULL CHECK(total_sats=50*unit_sats),
 CHECK(abs(coin_cents-kraken_cents)*100<=min(coin_cents,kraken_cents)),
 CHECK(created-coin_at BETWEEN -5000 AND 120000 AND created-kraken_at BETWEEN -5000 AND 120000)
);
CREATE TRIGGER campaign_quote_frozen BEFORE UPDATE ON campaign_quote BEGIN SELECT RAISE(ABORT,'immutable campaign price'); END;
CREATE TRIGGER campaign_quote_kept BEFORE DELETE ON campaign_quote BEGIN SELECT RAISE(ABORT,'immutable campaign price'); END;
CREATE TABLE campaign_deposits(
 task TEXT PRIMARY KEY NOT NULL CHECK(task='caracas-50-v1'), amount INTEGER NOT NULL CHECK(amount>0),
 state TEXT NOT NULL CHECK(state IN ('open','minting','funded')),quote_enc TEXT NOT NULL,invoice TEXT UNIQUE NOT NULL,
 payment_hash TEXT UNIQUE NOT NULL,expiry INTEGER NOT NULL,outputs_enc TEXT,created INTEGER NOT NULL,
 CHECK((state='open')=(outputs_enc IS NULL))
);
CREATE TABLE campaign_credit(
 capture TEXT PRIMARY KEY NOT NULL,worker TEXT NOT NULL REFERENCES workers(id), at INTEGER NOT NULL
);
DROP VIEW lifetime_committed;
CREATE VIEW lifetime_committed AS SELECT
 COALESCE((SELECT SUM(amount) FROM submissions WHERE state IN ('pending','accepted')),0)
 + COALESCE((SELECT SUM(amount) FROM market_reward_holds WHERE state='held'),0)
 + COALESCE((SELECT SUM(sats) FROM network_fee_reserves),0)
 + COALESCE((SELECT d.amount-(SELECT count(*) FROM campaign_credit)*q.unit_sats FROM campaign_deposits d CROSS JOIN campaign_quote q),0) AS sats;
CREATE TRIGGER wallet_limit_guard BEFORE INSERT ON wallet_limits WHEN NEW.cap<(SELECT sats FROM lifetime_committed) BEGIN SELECT RAISE(ABORT,'existing commitments exceed cap'); END;
DROP TRIGGER fee_cap;
CREATE TRIGGER fee_cap BEFORE INSERT ON network_fee_reserves WHEN (SELECT sats FROM lifetime_committed)+NEW.sats>(SELECT sats FROM lifetime_limit) BEGIN SELECT RAISE(ABORT,'lifetime fee cap'); END;
DROP TRIGGER reward_cap;
CREATE TRIGGER reward_cap BEFORE INSERT ON submissions BEGIN
 SELECT CASE WHEN NEW.state!='pending' OR NEW.amount!=(SELECT reward FROM missions WHERE id=NEW.mission) OR
 (SELECT sats FROM lifetime_committed)+NEW.amount>(SELECT sats FROM lifetime_limit) THEN RAISE(ABORT,'lifetime reward cap') END;
END;
DROP TRIGGER market_hold_guard;
CREATE TRIGGER market_hold_guard BEFORE INSERT ON market_reward_holds BEGIN
 SELECT CASE WHEN NEW.state!='held' OR NEW.amount IS NOT (SELECT reward FROM market_tasks WHERE id=NEW.task)
 OR NEW.amount IS NOT (SELECT amount FROM market_deposits WHERE task=NEW.task) THEN RAISE(ABORT,'market reward mismatch') END;
 SELECT CASE WHEN (SELECT sats FROM lifetime_committed)+NEW.amount>(SELECT sats FROM lifetime_limit) THEN RAISE(ABORT,'market lifetime cap') END;
 SELECT CASE WHEN COALESCE((SELECT SUM(h.amount) FROM market_reward_holds h JOIN market_deposits d ON d.task=h.task
      WHERE d.state IN ('open','minting')),0)+NEW.amount>4000 AND
      (SELECT state FROM market_deposits WHERE task=NEW.task) IN ('open','minting')
      THEN RAISE(ABORT,'outstanding invoice cap') END;
END;
CREATE TRIGGER campaign_deposit_start BEFORE INSERT ON campaign_deposits BEGIN
 SELECT CASE WHEN NEW.state!='open' OR NOT EXISTS(SELECT 1 FROM campaign_quote WHERE total_sats=NEW.amount)
 OR NOT EXISTS(SELECT 1 FROM wallet_limits) OR NOT EXISTS(SELECT 1 FROM wallet_funding WHERE status='funded')
 OR EXISTS(SELECT 1 FROM market_deposits WHERE payment_hash=NEW.payment_hash)
 OR EXISTS(SELECT 1 FROM wallet_funding WHERE payment_hash=NEW.payment_hash)
 OR EXISTS(SELECT 1 FROM wallet_payouts WHERE payment_hash=NEW.payment_hash)
 OR NEW.amount+(SELECT sats FROM lifetime_committed)>(SELECT sats FROM lifetime_limit)
 THEN RAISE(ABORT,'campaign cannot reserve prepaid reward') END;
END;
CREATE TRIGGER campaign_market_hash BEFORE INSERT ON market_deposits WHEN EXISTS(SELECT 1 FROM campaign_deposits WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER campaign_payout_hash BEFORE INSERT ON wallet_payouts WHEN EXISTS(SELECT 1 FROM campaign_deposits WHERE payment_hash=NEW.payment_hash) OR EXISTS(SELECT 1 FROM market_deposits WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'use a separate payout invoice'); END;
CREATE TRIGGER campaign_deposit_kept BEFORE DELETE ON campaign_deposits BEGIN SELECT RAISE(ABORT,'permanent campaign reserve'); END;
CREATE TRIGGER campaign_deposit_flow BEFORE UPDATE ON campaign_deposits BEGIN
 SELECT CASE WHEN OLD.task IS NOT NEW.task OR OLD.amount IS NOT NEW.amount OR OLD.quote_enc IS NOT NEW.quote_enc OR OLD.invoice IS NOT NEW.invoice OR OLD.payment_hash IS NOT NEW.payment_hash OR OLD.expiry IS NOT NEW.expiry OR OLD.created IS NOT NEW.created OR (OLD.outputs_enc IS NOT NULL AND OLD.outputs_enc IS NOT NEW.outputs_enc) OR NOT ((OLD.state='open' AND NEW.state='minting') OR (OLD.state='minting' AND NEW.state='funded')) THEN RAISE(ABORT,'invalid campaign deposit transition') END;
END;
CREATE TRIGGER campaign_deposit_funded AFTER UPDATE OF state ON campaign_deposits WHEN NEW.state='funded' BEGIN
 SELECT CASE WHEN (SELECT COALESCE(SUM(amount),0) FROM wallet_proofs WHERE origin='campaign:'||NEW.task AND state='unspent')!=NEW.amount THEN RAISE(ABORT,'campaign funding mismatch') END;
 INSERT INTO missions SELECT 'campaign:caracas-50-v1',1,'Coloca un afiche','Un afiche aprobado',unit_sats,total_sats FROM campaign_quote;
END;
DROP TRIGGER wallet_proof_issue;
CREATE TRIGGER wallet_proof_issue BEFORE INSERT ON wallet_proofs BEGIN
 SELECT CASE WHEN NEW.state IS NOT 'unspent' OR NEW.payout IS NOT NULL OR NOT (
      EXISTS(SELECT 1 FROM wallet_funding WHERE id=NEW.origin AND status='minting')
      OR EXISTS(SELECT 1 FROM wallet_payouts WHERE id=NEW.origin AND state IN ('reserved','pending'))
      OR EXISTS(SELECT 1 FROM market_deposits WHERE NEW.origin='market:'||task AND state='minting')
      OR EXISTS(SELECT 1 FROM campaign_deposits WHERE NEW.origin='campaign:'||task AND state='minting'))
 THEN RAISE(ABORT,'proof origin') END;
END;
CREATE TRIGGER campaign_credit_guard BEFORE INSERT ON campaign_credit BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM campaign_deposits WHERE state='funded')
 OR (SELECT count(*) FROM campaign_credit)>=50 THEN RAISE(ABORT,'no funded placements remaining') END;
END;
CREATE TRIGGER campaign_credit_frozen BEFORE UPDATE ON campaign_credit BEGIN SELECT RAISE(ABORT,'immutable campaign credit'); END;
CREATE TRIGGER campaign_credit_kept BEFORE DELETE ON campaign_credit BEGIN SELECT RAISE(ABORT,'permanent campaign credit'); END;
CREATE TRIGGER campaign_submission_only BEFORE INSERT ON submissions WHEN NEW.mission LIKE 'campaign:%' BEGIN
 SELECT CASE WHEN NEW.mission!='campaign:caracas-50-v1' OR NOT EXISTS(SELECT 1 FROM campaign_credit WHERE NEW.id='campaign:'||capture AND worker=NEW.worker) THEN RAISE(ABORT,'no approved placement') END;
END;
CREATE TRIGGER campaign_apply_credit AFTER INSERT ON campaign_credit BEGIN
 INSERT INTO submissions(id,worker,mission,amount,stamp,body,hash)
 SELECT 'campaign:'||NEW.capture,NEW.worker,'campaign:caracas-50-v1',unit_sats,NEW.at,'{}','campaign:'||NEW.capture FROM campaign_quote;
 UPDATE submissions SET state='accepted',reviewed=NEW.at WHERE id='campaign:'||NEW.capture;
END;
DROP TRIGGER reserve_task;
CREATE TRIGGER reserve_task BEFORE INSERT ON submissions BEGIN
 SELECT CASE WHEN (SELECT budget FROM missions WHERE id=NEW.mission)<NEW.amount THEN RAISE(ABORT,'unfunded') END;
 SELECT CASE WHEN NEW.mission='book' AND (SELECT level FROM worker_progress WHERE worker=NEW.worker)<2 THEN RAISE(ABORT,'locked') END;
 SELECT CASE WHEN NEW.mission='nuance' AND (SELECT level FROM worker_progress WHERE worker=NEW.worker)<3 THEN RAISE(ABORT,'locked') END;
 SELECT CASE WHEN NEW.mission NOT LIKE 'posted:%' AND NEW.mission NOT LIKE 'campaign:%' AND (SELECT count(*) FROM submissions WHERE worker=NEW.worker AND state='pending')>=3 THEN RAISE(ABORT,'pending limit') END;
 UPDATE missions SET budget=budget-NEW.amount WHERE id=NEW.mission;
END;
