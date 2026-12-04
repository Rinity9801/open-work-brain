CREATE TABLE room_price(
 id INTEGER PRIMARY KEY CHECK(id=1), created INTEGER NOT NULL, coin_at INTEGER NOT NULL, kraken_at INTEGER NOT NULL,
 coin_cents INTEGER NOT NULL CHECK(coin_cents BETWEEN 100000 AND 10000000000),
 kraken_cents INTEGER NOT NULL CHECK(kraken_cents BETWEEN 100000 AND 10000000000),
 unit_sats INTEGER NOT NULL CHECK(unit_sats=(20000000000+coin_cents+kraken_cents-1)/(coin_cents+kraken_cents)),
 total_sats INTEGER NOT NULL CHECK(total_sats=25*unit_sats+1600),
 CHECK(abs(coin_cents-kraken_cents)*100<=min(coin_cents,kraken_cents)),
 CHECK(created-coin_at BETWEEN -5000 AND 120000 AND created-kraken_at BETWEEN -5000 AND 120000)
);
CREATE TRIGGER room_price_frozen BEFORE UPDATE ON room_price BEGIN SELECT RAISE(ABORT,'immutable campaign price'); END;
CREATE TRIGGER room_price_kept BEFORE DELETE ON room_price BEGIN SELECT RAISE(ABORT,'immutable campaign price'); END;
CREATE TABLE room_deposits(
 task TEXT PRIMARY KEY NOT NULL CHECK(task='room-posters-25-v1'), amount INTEGER NOT NULL CHECK(amount>0),
 state TEXT NOT NULL CHECK(state IN ('open','minting','funded')),quote_enc TEXT NOT NULL,invoice TEXT UNIQUE NOT NULL,
 payment_hash TEXT UNIQUE NOT NULL,expiry INTEGER NOT NULL,outputs_enc TEXT,created INTEGER NOT NULL,
 CHECK((state='open')=(outputs_enc IS NULL))
);

CREATE TABLE room_seats(worker TEXT PRIMARY KEY REFERENCES workers(id),until_ms INTEGER NOT NULL, tries INTEGER NOT NULL DEFAULT 0);
CREATE TABLE room_credits(worker TEXT PRIMARY KEY REFERENCES workers(id), digest TEXT NOT NULL UNIQUE, at INTEGER NOT NULL);
DROP VIEW lifetime_committed;
CREATE VIEW lifetime_committed AS SELECT
 COALESCE((SELECT SUM(amount) FROM submissions WHERE state IN ('pending','accepted')),0)
 + COALESCE((SELECT SUM(amount) FROM market_reward_holds WHERE state='held'),0)
 + COALESCE((SELECT SUM(sats) FROM network_fee_reserves),0)
 + COALESCE((SELECT CASE WHEN EXISTS(SELECT 1 FROM bundle_deposits WHERE state='funded')
 THEN unit_sats*(51-(SELECT count(*) FROM campaign_credit)-(SELECT count(*) FROM demo_credit))
 ELSE total_sats END FROM bundle_price WHERE id=1),0)+ COALESCE((SELECT CASE WHEN EXISTS(SELECT 1 FROM room_deposits WHERE state='funded') THEN (25-(SELECT count(*) FROM room_credits))*unit_sats ELSE total_sats END FROM room_price),0) AS sats;
CREATE TRIGGER room_price_headroom BEFORE INSERT ON room_price WHEN NOT EXISTS(SELECT 1 FROM room_price) BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM wallet_limits) OR NOT EXISTS(SELECT 1 FROM wallet_pool WHERE id=1)
 OR NEW.total_sats+(SELECT sats FROM lifetime_committed)>(SELECT sats FROM lifetime_limit)
 THEN RAISE(ABORT,'cannot reserve combined funding') END;
END;
CREATE TRIGGER room_deposit_guard BEFORE INSERT ON room_deposits BEGIN
 SELECT CASE WHEN NEW.state!='open' OR NOT EXISTS(SELECT 1 FROM room_price WHERE total_sats=NEW.amount)
 OR EXISTS(SELECT 1 FROM bundle_deposits WHERE payment_hash=NEW.payment_hash)
 OR EXISTS(SELECT 1 FROM market_deposits WHERE payment_hash=NEW.payment_hash)
 OR EXISTS(SELECT 1 FROM wallet_funding WHERE payment_hash=NEW.payment_hash)
 OR EXISTS(SELECT 1 FROM wallet_payouts WHERE payment_hash=NEW.payment_hash)
 THEN RAISE(ABORT,'invalid combined funding') END;
END;
CREATE TRIGGER room_hash_market_deposits BEFORE INSERT ON market_deposits WHEN EXISTS(SELECT 1 FROM room_deposits WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER room_hash_wallet_funding BEFORE INSERT ON wallet_funding WHEN EXISTS(SELECT 1 FROM room_deposits WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER room_hash_wallet_payouts BEFORE INSERT ON wallet_payouts WHEN EXISTS(SELECT 1 FROM room_deposits WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER room_deposit_kept BEFORE DELETE ON room_deposits BEGIN SELECT RAISE(ABORT,'permanent campaign reserve'); END;
CREATE TRIGGER room_deposit_flow BEFORE UPDATE ON room_deposits BEGIN
 SELECT CASE WHEN OLD.task IS NOT NEW.task OR OLD.amount IS NOT NEW.amount OR OLD.quote_enc IS NOT NEW.quote_enc OR OLD.invoice IS NOT NEW.invoice OR OLD.payment_hash IS NOT NEW.payment_hash OR OLD.expiry IS NOT NEW.expiry OR OLD.created IS NOT NEW.created OR (OLD.outputs_enc IS NOT NULL AND OLD.outputs_enc IS NOT NEW.outputs_enc) OR NOT ((OLD.state='open' AND NEW.state='minting') OR (OLD.state='minting' AND NEW.state='funded')) THEN RAISE(ABORT,'invalid campaign deposit transition') END;
END;
DROP TRIGGER wallet_proof_issue;
CREATE TRIGGER wallet_proof_issue BEFORE INSERT ON wallet_proofs BEGIN
 SELECT CASE WHEN NEW.state IS NOT 'unspent' OR NEW.payout IS NOT NULL OR NOT (
 EXISTS(SELECT 1 FROM wallet_funding WHERE id=NEW.origin AND status='minting')
 OR EXISTS(SELECT 1 FROM wallet_payouts WHERE id=NEW.origin AND state IN ('reserved','pending'))
 OR EXISTS(SELECT 1 FROM market_deposits WHERE NEW.origin='market:'||task AND state='minting')
 OR (NEW.origin IN ('room:rewards','room:fees') AND EXISTS(SELECT 1 FROM room_deposits WHERE state='minting'))
 OR (NEW.origin IN ('bundle:posters','bundle:demo','bundle:fees') AND EXISTS(SELECT 1 FROM bundle_deposits WHERE state='minting')))
 THEN RAISE(ABORT,'proof origin') END;
END;

CREATE TRIGGER room_hash_bundle BEFORE INSERT ON bundle_deposits WHEN EXISTS(SELECT 1 FROM room_deposits WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER room_funded AFTER UPDATE OF state ON room_deposits WHEN NEW.state='funded' BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM room_price p WHERE p.total_sats=NEW.amount AND p.unit_sats*25=(SELECT coalesce(sum(amount),0) FROM wallet_proofs WHERE origin='room:rewards' AND state='unspent') AND 1600=(SELECT coalesce(sum(amount),0) FROM wallet_proofs WHERE origin='room:fees' AND state='unspent')) THEN RAISE(ABORT,'room allocations incomplete') END;
 INSERT INTO missions SELECT 'room:posters-25',1,'Room posters','One verified poster photo per worker',unit_sats,25*unit_sats FROM room_price;
 UPDATE wallet_pool SET fees=fees+1600 WHERE id=1;
 SELECT CASE WHEN changes()!=1 THEN RAISE(ABORT,'no fee wallet') END;
END;
CREATE TRIGGER room_credit_guard BEFORE INSERT ON room_credits BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM room_deposits WHERE state='funded') OR (SELECT count(*) FROM room_credits)>=25 OR NOT EXISTS(SELECT 1 FROM room_seats WHERE worker=NEW.worker AND until_ms>=NEW.at) THEN RAISE(ABORT,'room reward unavailable') END;
END;
CREATE TRIGGER room_credit_frozen BEFORE UPDATE ON room_credits BEGIN SELECT RAISE(ABORT,'permanent room credit'); END;
CREATE TRIGGER room_credit_kept BEFORE DELETE ON room_credits BEGIN SELECT RAISE(ABORT,'permanent room credit'); END;
CREATE TRIGGER room_submission_only BEFORE INSERT ON submissions WHEN NEW.mission LIKE 'room:%' BEGIN
 SELECT CASE WHEN NEW.mission!='room:posters-25' OR NOT EXISTS(SELECT 1 FROM room_credits WHERE NEW.id='room:'||digest AND worker=NEW.worker) THEN RAISE(ABORT,'no room credit') END;
END;
CREATE TRIGGER room_credit_apply AFTER INSERT ON room_credits BEGIN
 INSERT INTO submissions(id,worker,mission,amount,stamp,body,hash) SELECT 'room:'||NEW.digest,NEW.worker,'room:posters-25',unit_sats,NEW.at,'{}','room:'||NEW.digest FROM room_price;
 UPDATE submissions SET state='accepted',reviewed=NEW.at WHERE id='room:'||NEW.digest;
 DELETE FROM room_seats WHERE worker=NEW.worker;
END;
-- Preserve an approximate map cell after the existing GPS retention period.
CREATE TABLE poster_map_cells(capture TEXT PRIMARY KEY REFERENCES campaign_credit(capture),lat REAL NOT NULL,lng REAL NOT NULL);
INSERT INTO poster_map_cells SELECT k.capture,round(c.lat,1),round(c.lng,1) FROM campaign_credit k JOIN caracas_captures c ON c.id=k.capture WHERE c.lat IS NOT NULL AND c.lng IS NOT NULL;
CREATE TRIGGER poster_map_credit AFTER INSERT ON campaign_credit BEGIN
 INSERT INTO poster_map_cells SELECT id,round(lat,1),round(lng,1) FROM caracas_captures WHERE id=NEW.capture AND lat IS NOT NULL AND lng IS NOT NULL;
END;
