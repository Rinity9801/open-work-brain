CREATE TABLE tester_deposit(
 task TEXT PRIMARY KEY NOT NULL CHECK(task='private-venue-ten-v1'), amount INTEGER NOT NULL CHECK(amount>0),
 state TEXT NOT NULL CHECK(state IN ('open','minting','funded')),quote_enc TEXT NOT NULL,invoice TEXT UNIQUE NOT NULL,
 payment_hash TEXT UNIQUE NOT NULL,expiry INTEGER NOT NULL,outputs_enc TEXT,created INTEGER NOT NULL,
 CHECK((state='open')=(outputs_enc IS NULL))
);

CREATE TABLE tester_price(id INTEGER PRIMARY KEY CHECK(id=1),unit INTEGER NOT NULL CHECK(unit BETWEEN 1 AND 100000),quoted INTEGER NOT NULL,invite_hash TEXT NOT NULL,worker TEXT REFERENCES workers(id));
CREATE TABLE tester_credits(digest TEXT PRIMARY KEY,worker TEXT NOT NULL REFERENCES workers(id),taken INTEGER NOT NULL UNIQUE);
DROP VIEW lifetime_committed;
CREATE VIEW lifetime_committed AS SELECT
 COALESCE((SELECT SUM(amount) FROM submissions WHERE state IN ('pending','accepted')),0)
 + COALESCE((SELECT SUM(amount) FROM market_reward_holds WHERE state='held'),0)
 + COALESCE((SELECT SUM(sats) FROM network_fee_reserves),0)
 + COALESCE((SELECT CASE WHEN EXISTS(SELECT 1 FROM bundle_deposits WHERE state='funded')
 THEN unit_sats*(51-(SELECT count(*) FROM campaign_credit)-(SELECT count(*) FROM demo_credit))
 ELSE total_sats END FROM bundle_price WHERE id=1),0)+ COALESCE((SELECT CASE WHEN EXISTS(SELECT 1 FROM room_deposits WHERE state='funded') THEN (25-(SELECT count(*) FROM room_credits))*unit_sats ELSE total_sats END FROM room_price),0) + COALESCE((SELECT amount FROM poster_topup),0) + COALESCE((SELECT amount-(SELECT count(*) FROM impression_answers WHERE state='accepted')*(amount/5) FROM impression_deposit),0) + COALESCE((SELECT amount-(SELECT count(*) FROM tester_credits)*(amount/10) FROM tester_deposit),0) AS sats;
CREATE TRIGGER tester_deposit_guard BEFORE INSERT ON tester_deposit BEGIN
 SELECT CASE WHEN NEW.state!='open' OR NOT EXISTS(SELECT 1 FROM tester_price WHERE unit*10=NEW.amount) OR EXISTS(SELECT 1 FROM impression_deposit WHERE payment_hash=NEW.payment_hash) OR EXISTS(SELECT 1 FROM poster_topup WHERE payment_hash=NEW.payment_hash) OR NEW.amount+(SELECT sats FROM lifetime_committed)>(SELECT sats FROM lifetime_limit) OR EXISTS(SELECT 1 FROM room_deposits WHERE payment_hash=NEW.payment_hash)
 OR EXISTS(SELECT 1 FROM bundle_deposits WHERE payment_hash=NEW.payment_hash)
 OR EXISTS(SELECT 1 FROM market_deposits WHERE payment_hash=NEW.payment_hash)
 OR EXISTS(SELECT 1 FROM wallet_funding WHERE payment_hash=NEW.payment_hash)
 OR EXISTS(SELECT 1 FROM wallet_payouts WHERE payment_hash=NEW.payment_hash)
 THEN RAISE(ABORT,'invalid combined funding') END;
END;
CREATE TRIGGER tester_hash_market_deposits BEFORE INSERT ON market_deposits WHEN EXISTS(SELECT 1 FROM tester_deposit WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER tester_hash_wallet_funding BEFORE INSERT ON wallet_funding WHEN EXISTS(SELECT 1 FROM tester_deposit WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER tester_hash_wallet_payouts BEFORE INSERT ON wallet_payouts WHEN EXISTS(SELECT 1 FROM tester_deposit WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER tester_deposit_kept BEFORE DELETE ON tester_deposit BEGIN SELECT RAISE(ABORT,'permanent campaign reserve'); END;
CREATE TRIGGER tester_deposit_flow BEFORE UPDATE ON tester_deposit BEGIN
 SELECT CASE WHEN OLD.task IS NOT NEW.task OR OLD.amount IS NOT NEW.amount OR OLD.quote_enc IS NOT NEW.quote_enc OR OLD.invoice IS NOT NEW.invoice OR OLD.payment_hash IS NOT NEW.payment_hash OR OLD.expiry IS NOT NEW.expiry OR OLD.created IS NOT NEW.created OR (OLD.outputs_enc IS NOT NULL AND OLD.outputs_enc IS NOT NEW.outputs_enc) OR NOT ((OLD.state='open' AND NEW.state='minting') OR (OLD.state='minting' AND NEW.state='funded')) THEN RAISE(ABORT,'invalid campaign deposit transition') END;
END;
DROP TRIGGER wallet_proof_issue;
CREATE TRIGGER wallet_proof_issue BEFORE INSERT ON wallet_proofs BEGIN
 SELECT CASE WHEN NEW.state IS NOT 'unspent' OR NEW.payout IS NOT NULL OR NOT (
 EXISTS(SELECT 1 FROM wallet_funding WHERE id=NEW.origin AND status='minting')
 OR EXISTS(SELECT 1 FROM wallet_payouts WHERE id=NEW.origin AND state IN ('reserved','pending'))
 OR EXISTS(SELECT 1 FROM market_deposits WHERE NEW.origin='market:'||task AND state='minting')
 OR (NEW.origin='final:posters' AND EXISTS(SELECT 1 FROM poster_topup WHERE state='minting'))
 OR (NEW.origin='impression:rewards' AND EXISTS(SELECT 1 FROM impression_deposit WHERE state='minting'))
 OR (NEW.origin='tester:rewards' AND EXISTS(SELECT 1 FROM tester_deposit WHERE state='minting'))
 OR (NEW.origin IN ('room:rewards','room:fees') AND EXISTS(SELECT 1 FROM room_deposits WHERE state='minting'))
 OR (NEW.origin IN ('bundle:posters','bundle:demo','bundle:fees') AND EXISTS(SELECT 1 FROM bundle_deposits WHERE state='minting')))
 THEN RAISE(ABORT,'proof origin') END;
END;

CREATE TRIGGER tester_hash_bundle BEFORE INSERT ON bundle_deposits WHEN EXISTS(SELECT 1 FROM tester_deposit WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER tester_hash_room BEFORE INSERT ON room_deposits WHEN EXISTS(SELECT 1 FROM tester_deposit WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;

CREATE TRIGGER tester_hash_final BEFORE INSERT ON poster_topup WHEN EXISTS(SELECT 1 FROM tester_deposit WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER tester_funded AFTER UPDATE OF state ON tester_deposit WHEN NEW.state='funded' BEGIN
 SELECT CASE WHEN NEW.amount!=(SELECT coalesce(sum(amount),0) FROM wallet_proofs WHERE origin='tester:rewards' AND state='unspent') THEN RAISE(ABORT,'funding mismatch') END;
 INSERT INTO missions SELECT 'tester:venue-ten',1,'Private venue test','Verified venue photo',unit,10*unit FROM tester_price;
END;

CREATE TRIGGER tester_hash_impression BEFORE INSERT ON impression_deposit WHEN EXISTS(SELECT 1 FROM tester_deposit WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER tester_credit_guard BEFORE INSERT ON tester_credits BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM tester_price WHERE worker=NEW.worker)
 OR NOT EXISTS(SELECT 1 FROM tester_deposit WHERE state='funded') OR (SELECT count(*) FROM tester_credits)>=10
 OR EXISTS(SELECT 1 FROM room_credits WHERE digest=NEW.digest) OR EXISTS(SELECT 1 FROM caracas_demo_winner WHERE digest=NEW.digest)
 OR EXISTS(SELECT 1 FROM caracas_captures WHERE digest=NEW.digest)
 THEN RAISE(ABORT,'reward unavailable or repeated photo') END;
END;
CREATE TRIGGER tester_earned AFTER INSERT ON tester_credits BEGIN
 INSERT INTO submissions(id,worker,mission,amount,stamp,body,hash) SELECT 'tester:'||NEW.digest,NEW.worker,'tester:venue-ten',unit,NEW.taken,'{}','tester:'||NEW.digest FROM tester_price;
 UPDATE submissions SET state='accepted',reviewed=unixepoch()*1000 WHERE id='tester:'||NEW.digest;
END;
