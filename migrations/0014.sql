-- Only this single $60 checkout may fund the 50 rewards, the demo reward and routing fees.
-- An older outstanding standalone invoice would require manual reconciliation first.
CREATE TABLE prior_campaign_empty(n INTEGER NOT NULL CHECK(n=0));
INSERT INTO prior_campaign_empty SELECT count(*) FROM campaign_quote;
INSERT INTO prior_campaign_empty SELECT count(*) FROM campaign_deposits;
DROP TABLE prior_campaign_empty;
CREATE TRIGGER old_campaign_checkout_closed BEFORE INSERT ON campaign_deposits BEGIN SELECT RAISE(ABORT,'use combined funding'); END;
CREATE TRIGGER old_campaign_price_closed BEFORE INSERT ON campaign_quote BEGIN SELECT RAISE(ABORT,'use combined funding'); END;
CREATE TABLE bundle_price(
 id INTEGER PRIMARY KEY CHECK(id=1), created INTEGER NOT NULL, coin_at INTEGER NOT NULL, kraken_at INTEGER NOT NULL,
 coin_cents INTEGER NOT NULL CHECK(coin_cents BETWEEN 100000 AND 10000000000),
 kraken_cents INTEGER NOT NULL CHECK(kraken_cents BETWEEN 100000 AND 10000000000),
 unit_sats INTEGER NOT NULL CHECK(unit_sats=(20000000000+coin_cents+kraken_cents-1)/(coin_cents+kraken_cents)),
 total_sats INTEGER NOT NULL CHECK(total_sats=(1200000000000+coin_cents+kraken_cents-1)/(coin_cents+kraken_cents) AND total_sats>51*unit_sats),
 CHECK(abs(coin_cents-kraken_cents)*100<=min(coin_cents,kraken_cents)),
 CHECK(created-coin_at BETWEEN -5000 AND 120000 AND created-kraken_at BETWEEN -5000 AND 120000)
);
CREATE TRIGGER bundle_price_frozen BEFORE UPDATE ON bundle_price BEGIN SELECT RAISE(ABORT,'immutable campaign price'); END;
CREATE TRIGGER bundle_price_kept BEFORE DELETE ON bundle_price BEGIN SELECT RAISE(ABORT,'immutable campaign price'); END;
CREATE TABLE bundle_deposits(
 task TEXT PRIMARY KEY NOT NULL CHECK(task='venue-caracas-60-v1'), amount INTEGER NOT NULL CHECK(amount>0),
 state TEXT NOT NULL CHECK(state IN ('open','minting','funded')),quote_enc TEXT NOT NULL,invoice TEXT UNIQUE NOT NULL,
 payment_hash TEXT UNIQUE NOT NULL,expiry INTEGER NOT NULL,outputs_enc TEXT,created INTEGER NOT NULL,
 CHECK((state='open')=(outputs_enc IS NULL))
);
CREATE TABLE demo_credit(
 id INTEGER PRIMARY KEY CHECK(id=1),capture TEXT NOT NULL UNIQUE,worker TEXT NOT NULL REFERENCES workers(id), at INTEGER NOT NULL
);

DROP VIEW lifetime_committed;
CREATE VIEW lifetime_committed AS SELECT
 COALESCE((SELECT SUM(amount) FROM submissions WHERE state IN ('pending','accepted')),0)
 + COALESCE((SELECT SUM(amount) FROM market_reward_holds WHERE state='held'),0)
 + COALESCE((SELECT SUM(sats) FROM network_fee_reserves),0)
 + COALESCE((SELECT CASE WHEN EXISTS(SELECT 1 FROM bundle_deposits WHERE state='funded')
 THEN unit_sats*(51-(SELECT count(*) FROM campaign_credit)-(SELECT count(*) FROM demo_credit))
 ELSE total_sats END FROM bundle_price WHERE id=1),0) AS sats;
CREATE TRIGGER bundle_price_headroom BEFORE INSERT ON bundle_price WHEN NOT EXISTS(SELECT 1 FROM bundle_price) BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM wallet_limits) OR NOT EXISTS(SELECT 1 FROM wallet_pool WHERE id=1)
 OR NEW.total_sats+(SELECT sats FROM lifetime_committed)>(SELECT sats FROM lifetime_limit)
 THEN RAISE(ABORT,'cannot reserve combined funding') END;
END;
CREATE TRIGGER bundle_deposit_guard BEFORE INSERT ON bundle_deposits BEGIN
 SELECT CASE WHEN NEW.state!='open' OR NOT EXISTS(SELECT 1 FROM bundle_price WHERE total_sats=NEW.amount)
 OR EXISTS(SELECT 1 FROM market_deposits WHERE payment_hash=NEW.payment_hash)
 OR EXISTS(SELECT 1 FROM wallet_funding WHERE payment_hash=NEW.payment_hash)
 OR EXISTS(SELECT 1 FROM wallet_payouts WHERE payment_hash=NEW.payment_hash)
 THEN RAISE(ABORT,'invalid combined funding') END;
END;
CREATE TRIGGER bundle_hash_market_deposits BEFORE INSERT ON market_deposits WHEN EXISTS(SELECT 1 FROM bundle_deposits WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER bundle_hash_wallet_funding BEFORE INSERT ON wallet_funding WHEN EXISTS(SELECT 1 FROM bundle_deposits WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER bundle_hash_wallet_payouts BEFORE INSERT ON wallet_payouts WHEN EXISTS(SELECT 1 FROM bundle_deposits WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER bundle_deposit_kept BEFORE DELETE ON bundle_deposits BEGIN SELECT RAISE(ABORT,'permanent campaign reserve'); END;
CREATE TRIGGER bundle_deposit_flow BEFORE UPDATE ON bundle_deposits BEGIN
 SELECT CASE WHEN OLD.task IS NOT NEW.task OR OLD.amount IS NOT NEW.amount OR OLD.quote_enc IS NOT NEW.quote_enc OR OLD.invoice IS NOT NEW.invoice OR OLD.payment_hash IS NOT NEW.payment_hash OR OLD.expiry IS NOT NEW.expiry OR OLD.created IS NOT NEW.created OR (OLD.outputs_enc IS NOT NULL AND OLD.outputs_enc IS NOT NEW.outputs_enc) OR NOT ((OLD.state='open' AND NEW.state='minting') OR (OLD.state='minting' AND NEW.state='funded')) THEN RAISE(ABORT,'invalid campaign deposit transition') END;
END;
CREATE TRIGGER bundle_funded AFTER UPDATE OF state ON bundle_deposits WHEN NEW.state='funded' BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM bundle_price p WHERE total_sats=NEW.amount
 AND 50*unit_sats=(SELECT coalesce(sum(amount),0) FROM wallet_proofs WHERE origin='bundle:posters' AND state='unspent')
 AND unit_sats=(SELECT coalesce(sum(amount),0) FROM wallet_proofs WHERE origin='bundle:demo' AND state='unspent')
 AND total_sats-51*unit_sats=(SELECT coalesce(sum(amount),0) FROM wallet_proofs WHERE origin='bundle:fees' AND state='unspent'))
 THEN RAISE(ABORT,'combined funding allocations do not match') END;
 INSERT INTO missions SELECT 'campaign:caracas-50-v1',1,'Coloca un afiche','Un afiche aprobado',unit_sats,50*unit_sats FROM bundle_price;
 INSERT INTO missions SELECT 'demo:venue-one-v1',1,'Venue demo','One verified venue placement',unit_sats,unit_sats FROM bundle_price;
 UPDATE wallet_pool SET fees=fees+(SELECT total_sats-51*unit_sats FROM bundle_price) WHERE id=1;
 SELECT CASE WHEN changes()!=1 THEN RAISE(ABORT,'no fee wallet') END;
END;
DROP TRIGGER wallet_proof_issue;
CREATE TRIGGER wallet_proof_issue BEFORE INSERT ON wallet_proofs BEGIN
 SELECT CASE WHEN NEW.state IS NOT 'unspent' OR NEW.payout IS NOT NULL OR NOT (
 EXISTS(SELECT 1 FROM wallet_funding WHERE id=NEW.origin AND status='minting')
 OR EXISTS(SELECT 1 FROM wallet_payouts WHERE id=NEW.origin AND state IN ('reserved','pending'))
 OR EXISTS(SELECT 1 FROM market_deposits WHERE NEW.origin='market:'||task AND state='minting')
 OR (NEW.origin IN ('bundle:posters','bundle:demo','bundle:fees') AND EXISTS(SELECT 1 FROM bundle_deposits WHERE state='minting')))
 THEN RAISE(ABORT,'proof origin') END;
END;
DROP TRIGGER campaign_credit_guard;
CREATE TRIGGER campaign_credit_guard BEFORE INSERT ON campaign_credit BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM bundle_deposits WHERE state='funded')
 OR (SELECT count(*) FROM campaign_credit)>=50 THEN RAISE(ABORT,'no funded placements remaining') END;
END;
DROP TRIGGER campaign_apply_credit;
CREATE TRIGGER campaign_apply_credit AFTER INSERT ON campaign_credit BEGIN
 INSERT INTO submissions(id,worker,mission,amount,stamp,body,hash)
 SELECT 'campaign:'||NEW.capture,NEW.worker,'campaign:caracas-50-v1',unit_sats,NEW.at,'{}','campaign:'||NEW.capture FROM bundle_price;
 UPDATE submissions SET state='accepted',reviewed=NEW.at WHERE id='campaign:'||NEW.capture;
END;
CREATE TRIGGER demo_credit_guard BEFORE INSERT ON demo_credit BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM bundle_deposits WHERE state='funded')
 OR (SELECT count(*) FROM demo_credit)>=1 THEN RAISE(ABORT,'demo already claimed or not funded') END;
END;
CREATE TRIGGER demo_credit_frozen BEFORE UPDATE ON demo_credit BEGIN SELECT RAISE(ABORT,'immutable demo credit'); END;
CREATE TRIGGER demo_credit_kept BEFORE DELETE ON demo_credit BEGIN SELECT RAISE(ABORT,'permanent demo credit'); END;
CREATE TRIGGER demo_submission_only BEFORE INSERT ON submissions WHEN NEW.mission LIKE 'demo:%' BEGIN
 SELECT CASE WHEN NEW.mission!='demo:venue-one-v1' OR NOT EXISTS(SELECT 1 FROM demo_credit WHERE NEW.id='demo:'||capture AND worker=NEW.worker) THEN RAISE(ABORT,'no verified demo') END;
END;
CREATE TRIGGER demo_apply_credit AFTER INSERT ON demo_credit BEGIN
 INSERT INTO submissions(id,worker,mission,amount,stamp,body,hash)
 SELECT 'demo:'||NEW.capture,NEW.worker,'demo:venue-one-v1',unit_sats,NEW.at,'{}','demo:'||NEW.capture FROM bundle_price;
 UPDATE submissions SET state='accepted',reviewed=NEW.at WHERE id='demo:'||NEW.capture;
END;
DROP TRIGGER reserve_task;
CREATE TRIGGER reserve_task BEFORE INSERT ON submissions BEGIN
 SELECT CASE WHEN (SELECT budget FROM missions WHERE id=NEW.mission)<NEW.amount THEN RAISE(ABORT,'unfunded') END;
 SELECT CASE WHEN NEW.mission='book' AND (SELECT level FROM worker_progress WHERE worker=NEW.worker)<2 THEN RAISE(ABORT,'locked') END;
 SELECT CASE WHEN NEW.mission='nuance' AND (SELECT level FROM worker_progress WHERE worker=NEW.worker)<3 THEN RAISE(ABORT,'locked') END;
 SELECT CASE WHEN NEW.mission NOT LIKE 'posted:%' AND NEW.mission NOT LIKE 'campaign:%' AND NEW.mission NOT LIKE 'demo:%' AND (SELECT count(*) FROM submissions WHERE worker=NEW.worker AND state='pending')>=3 THEN RAISE(ABORT,'pending limit') END;
 UPDATE missions SET budget=budget-NEW.amount WHERE id=NEW.mission;
END;
