CREATE TABLE impression_deposit(
 task TEXT PRIMARY KEY NOT NULL CHECK(task='leo-impressions-v1'), amount INTEGER NOT NULL CHECK(amount>0),
 state TEXT NOT NULL CHECK(state IN ('open','minting','funded')),quote_enc TEXT NOT NULL,invoice TEXT UNIQUE NOT NULL,
 payment_hash TEXT UNIQUE NOT NULL,expiry INTEGER NOT NULL,outputs_enc TEXT,created INTEGER NOT NULL,
 CHECK((state='open')=(outputs_enc IS NULL))
);

CREATE TABLE impression_price(id INTEGER PRIMARY KEY CHECK(id=1),unit INTEGER NOT NULL CHECK(unit BETWEEN 1 AND 100000),quoted INTEGER NOT NULL);
CREATE TABLE impression_answers(id TEXT PRIMARY KEY,worker TEXT NOT NULL UNIQUE REFERENCES workers(id),answer TEXT NOT NULL CHECK(length(answer) BETWEEN 5 AND 2000),state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','accepted','declined')),at INTEGER NOT NULL);
DROP VIEW lifetime_committed;
CREATE VIEW lifetime_committed AS SELECT
 COALESCE((SELECT SUM(amount) FROM submissions WHERE state IN ('pending','accepted')),0)
 + COALESCE((SELECT SUM(amount) FROM market_reward_holds WHERE state='held'),0)
 + COALESCE((SELECT SUM(sats) FROM network_fee_reserves),0)
 + COALESCE((SELECT CASE WHEN EXISTS(SELECT 1 FROM bundle_deposits WHERE state='funded')
 THEN unit_sats*(51-(SELECT count(*) FROM campaign_credit)-(SELECT count(*) FROM demo_credit))
 ELSE total_sats END FROM bundle_price WHERE id=1),0)+ COALESCE((SELECT CASE WHEN EXISTS(SELECT 1 FROM room_deposits WHERE state='funded') THEN (25-(SELECT count(*) FROM room_credits))*unit_sats ELSE total_sats END FROM room_price),0) + COALESCE((SELECT amount FROM poster_topup),0) + COALESCE((SELECT amount-(SELECT count(*) FROM impression_answers WHERE state='accepted')*(amount/5) FROM impression_deposit),0) AS sats;
CREATE TRIGGER impression_deposit_guard BEFORE INSERT ON impression_deposit BEGIN
 SELECT CASE WHEN NEW.state!='open' OR NOT EXISTS(SELECT 1 FROM impression_price WHERE unit*5=NEW.amount) OR EXISTS(SELECT 1 FROM poster_topup WHERE payment_hash=NEW.payment_hash) OR NEW.amount+(SELECT sats FROM lifetime_committed)>(SELECT sats FROM lifetime_limit) OR EXISTS(SELECT 1 FROM room_deposits WHERE payment_hash=NEW.payment_hash)
 OR EXISTS(SELECT 1 FROM bundle_deposits WHERE payment_hash=NEW.payment_hash)
 OR EXISTS(SELECT 1 FROM market_deposits WHERE payment_hash=NEW.payment_hash)
 OR EXISTS(SELECT 1 FROM wallet_funding WHERE payment_hash=NEW.payment_hash)
 OR EXISTS(SELECT 1 FROM wallet_payouts WHERE payment_hash=NEW.payment_hash)
 THEN RAISE(ABORT,'invalid combined funding') END;
END;
CREATE TRIGGER impression_hash_market_deposits BEFORE INSERT ON market_deposits WHEN EXISTS(SELECT 1 FROM impression_deposit WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER impression_hash_wallet_funding BEFORE INSERT ON wallet_funding WHEN EXISTS(SELECT 1 FROM impression_deposit WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER impression_hash_wallet_payouts BEFORE INSERT ON wallet_payouts WHEN EXISTS(SELECT 1 FROM impression_deposit WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER impression_deposit_kept BEFORE DELETE ON impression_deposit BEGIN SELECT RAISE(ABORT,'permanent campaign reserve'); END;
CREATE TRIGGER impression_deposit_flow BEFORE UPDATE ON impression_deposit BEGIN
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
 OR (NEW.origin IN ('room:rewards','room:fees') AND EXISTS(SELECT 1 FROM room_deposits WHERE state='minting'))
 OR (NEW.origin IN ('bundle:posters','bundle:demo','bundle:fees') AND EXISTS(SELECT 1 FROM bundle_deposits WHERE state='minting')))
 THEN RAISE(ABORT,'proof origin') END;
END;

CREATE TRIGGER impression_hash_bundle BEFORE INSERT ON bundle_deposits WHEN EXISTS(SELECT 1 FROM impression_deposit WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER impression_hash_room BEFORE INSERT ON room_deposits WHEN EXISTS(SELECT 1 FROM impression_deposit WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;

CREATE TRIGGER impression_hash_final BEFORE INSERT ON poster_topup WHEN EXISTS(SELECT 1 FROM impression_deposit WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER impression_funded AFTER UPDATE OF state ON impression_deposit WHEN NEW.state='funded' BEGIN
 SELECT CASE WHEN NEW.amount!=(SELECT coalesce(sum(amount),0) FROM wallet_proofs WHERE origin='impression:rewards' AND state='unspent') THEN RAISE(ABORT,'funding mismatch') END;
 INSERT INTO missions SELECT 'leo:impressions',1,'First impressions of OpenWork','Paid first impressions',unit,5*unit FROM impression_price;
END;
CREATE TRIGGER impression_slot BEFORE INSERT ON impression_answers BEGIN
 SELECT CASE WHEN NEW.state!='pending' OR NOT EXISTS(SELECT 1 FROM impression_deposit WHERE state='funded') OR (SELECT count(*) FROM impression_answers WHERE state!='declined')>=5 THEN RAISE(ABORT,'no funded spots') END;
END;
CREATE TRIGGER impression_decision BEFORE UPDATE ON impression_answers WHEN OLD.state!='pending' OR NEW.state NOT IN ('accepted','declined') OR NEW.id!=OLD.id OR NEW.worker!=OLD.worker OR NEW.answer!=OLD.answer BEGIN SELECT RAISE(ABORT,'invalid decision'); END;
CREATE TRIGGER impression_earned AFTER UPDATE ON impression_answers WHEN NEW.state='accepted' BEGIN
 INSERT INTO submissions(id,worker,mission,amount,stamp,body,hash) SELECT 'impression:'||NEW.id,NEW.worker,'leo:impressions',unit,NEW.at,'{}','impression:'||NEW.id FROM impression_price;
 UPDATE submissions SET state='accepted',reviewed=unixepoch()*1000 WHERE id='impression:'||NEW.id;
END;
