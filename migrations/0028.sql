CREATE TABLE poster_250(
 task TEXT PRIMARY KEY NOT NULL CHECK(task='venezuela-next-100'), amount INTEGER NOT NULL CHECK(amount>0),
 state TEXT NOT NULL CHECK(state IN ('open','minting','funded')),quote_enc TEXT NOT NULL,invoice TEXT UNIQUE NOT NULL,
 payment_hash TEXT UNIQUE NOT NULL,expiry INTEGER NOT NULL,outputs_enc TEXT,created INTEGER NOT NULL,
 CHECK((state='open')=(outputs_enc IS NULL))
);

CREATE TABLE poster_250_intent(id INTEGER PRIMARY KEY CHECK(id=1));
ALTER TABLE caracas_job ADD COLUMN seat_cap INTEGER NOT NULL DEFAULT 50 CHECK(seat_cap BETWEEN 50 AND 51);
DROP VIEW lifetime_committed;
CREATE VIEW lifetime_committed AS SELECT
 COALESCE((SELECT SUM(amount) FROM submissions WHERE state IN ('pending','accepted')),0)
 + COALESCE((SELECT SUM(amount) FROM market_reward_holds WHERE state='held'),0)
 + COALESCE((SELECT SUM(sats) FROM network_fee_reserves),0)
 + COALESCE((SELECT CASE WHEN EXISTS(SELECT 1 FROM bundle_deposits WHERE state='funded')
 THEN unit_sats*(51-(SELECT count(*) FROM campaign_credit)-(SELECT count(*) FROM demo_credit))
 ELSE total_sats END FROM bundle_price WHERE id=1),0)+ COALESCE((SELECT CASE WHEN EXISTS(SELECT 1 FROM room_deposits WHERE state='funded') THEN (25-(SELECT count(*) FROM room_credits))*unit_sats ELSE total_sats END FROM room_price),0) + COALESCE((SELECT amount FROM poster_topup),0) + COALESCE((SELECT amount-(SELECT count(*) FROM impression_answers WHERE state='accepted')*(amount/5) FROM impression_deposit),0) + COALESCE((SELECT amount-(SELECT count(*) FROM tester_credits)*(amount/10) FROM tester_deposit),0) + COALESCE((SELECT amount FROM poster_250),0) AS sats;
CREATE TRIGGER poster_250_guard BEFORE INSERT ON poster_250 BEGIN
 SELECT CASE WHEN NEW.state!='open' OR NOT EXISTS(SELECT 1 FROM poster_250_intent) OR NOT EXISTS(SELECT 1 FROM poster_topup WHERE state='funded') OR NOT EXISTS(SELECT 1 FROM bundle_price WHERE unit_sats*100=NEW.amount) OR EXISTS(SELECT 1 FROM tester_deposit WHERE payment_hash=NEW.payment_hash) OR EXISTS(SELECT 1 FROM impression_deposit WHERE payment_hash=NEW.payment_hash) OR EXISTS(SELECT 1 FROM poster_topup WHERE payment_hash=NEW.payment_hash) OR NEW.amount+(SELECT sats FROM lifetime_committed)>(SELECT sats FROM lifetime_limit) OR EXISTS(SELECT 1 FROM room_deposits WHERE payment_hash=NEW.payment_hash)
 OR EXISTS(SELECT 1 FROM bundle_deposits WHERE payment_hash=NEW.payment_hash)
 OR EXISTS(SELECT 1 FROM market_deposits WHERE payment_hash=NEW.payment_hash)
 OR EXISTS(SELECT 1 FROM wallet_funding WHERE payment_hash=NEW.payment_hash)
 OR EXISTS(SELECT 1 FROM wallet_payouts WHERE payment_hash=NEW.payment_hash)
 THEN RAISE(ABORT,'invalid combined funding') END;
END;
CREATE TRIGGER extra250_hash_market_deposits BEFORE INSERT ON market_deposits WHEN EXISTS(SELECT 1 FROM poster_250 WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER extra250_hash_wallet_funding BEFORE INSERT ON wallet_funding WHEN EXISTS(SELECT 1 FROM poster_250 WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER extra250_hash_wallet_payouts BEFORE INSERT ON wallet_payouts WHEN EXISTS(SELECT 1 FROM poster_250 WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER poster_250_kept BEFORE DELETE ON poster_250 BEGIN SELECT RAISE(ABORT,'permanent campaign reserve'); END;
CREATE TRIGGER poster_250_flow BEFORE UPDATE ON poster_250 BEGIN
 SELECT CASE WHEN OLD.task IS NOT NEW.task OR OLD.amount IS NOT NEW.amount OR OLD.quote_enc IS NOT NEW.quote_enc OR OLD.invoice IS NOT NEW.invoice OR OLD.payment_hash IS NOT NEW.payment_hash OR OLD.expiry IS NOT NEW.expiry OR OLD.created IS NOT NEW.created OR (OLD.outputs_enc IS NOT NULL AND OLD.outputs_enc IS NOT NEW.outputs_enc) OR NOT ((OLD.state='open' AND NEW.state='minting') OR (OLD.state='minting' AND NEW.state='funded')) THEN RAISE(ABORT,'invalid campaign deposit transition') END;
END;
DROP TRIGGER wallet_proof_issue;
CREATE TRIGGER wallet_proof_issue BEFORE INSERT ON wallet_proofs BEGIN
 SELECT CASE WHEN NEW.state IS NOT 'unspent' OR NEW.payout IS NOT NULL OR NOT (
 EXISTS(SELECT 1 FROM wallet_funding WHERE id=NEW.origin AND status='minting')
 OR EXISTS(SELECT 1 FROM wallet_payouts WHERE id=NEW.origin AND state IN ('reserved','pending'))
 OR EXISTS(SELECT 1 FROM market_deposits WHERE NEW.origin='market:'||task AND state='minting')
 OR (NEW.origin='extra250:posters' AND EXISTS(SELECT 1 FROM poster_250 WHERE state='minting'))
 OR (NEW.origin='final:posters' AND EXISTS(SELECT 1 FROM poster_topup WHERE state='minting'))
 OR (NEW.origin='impression:rewards' AND EXISTS(SELECT 1 FROM impression_deposit WHERE state='minting'))
 OR (NEW.origin='tester:rewards' AND EXISTS(SELECT 1 FROM tester_deposit WHERE state='minting'))
 OR (NEW.origin IN ('room:rewards','room:fees') AND EXISTS(SELECT 1 FROM room_deposits WHERE state='minting'))
 OR (NEW.origin IN ('bundle:posters','bundle:demo','bundle:fees') AND EXISTS(SELECT 1 FROM bundle_deposits WHERE state='minting')))
 THEN RAISE(ABORT,'proof origin') END;
END;

CREATE TRIGGER extra250_hash_tester_deposit BEFORE INSERT ON tester_deposit WHEN EXISTS(SELECT 1 FROM poster_250 WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER extra250_hash_impression_deposit BEFORE INSERT ON impression_deposit WHEN EXISTS(SELECT 1 FROM poster_250 WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER extra250_hash_poster_topup BEFORE INSERT ON poster_topup WHEN EXISTS(SELECT 1 FROM poster_250 WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER extra250_hash_room_deposits BEFORE INSERT ON room_deposits WHEN EXISTS(SELECT 1 FROM poster_250 WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER extra250_hash_bundle_deposits BEFORE INSERT ON bundle_deposits WHEN EXISTS(SELECT 1 FROM poster_250 WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER extra250_funded AFTER UPDATE OF state ON poster_250 WHEN NEW.state='funded' BEGIN
 SELECT CASE WHEN NEW.amount!=(SELECT coalesce(sum(amount),0) FROM wallet_proofs WHERE origin='extra250:posters' AND state='unspent') THEN RAISE(ABORT,'poster funding not verified') END;
 UPDATE missions SET budget=budget+NEW.amount WHERE id='campaign:caracas-50-v1';
 SELECT CASE WHEN changes()!=1 THEN RAISE(ABORT,'missing campaign') END;
 UPDATE caracas_job SET poster_goal=250,seat_cap=51 WHERE id=1;
END;
DROP TRIGGER campaign_credit_guard;
CREATE TRIGGER campaign_credit_guard BEFORE INSERT ON campaign_credit BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM bundle_deposits WHERE state='funded')
 OR (SELECT count(*) FROM campaign_credit)>=(50+100*EXISTS(SELECT 1 FROM poster_topup WHERE state='funded')+100*EXISTS(SELECT 1 FROM poster_250 WHERE state='funded')) THEN RAISE(ABORT,'no funded placements remaining') END;
END;
DROP TRIGGER caracas_member_cap;
CREATE TRIGGER caracas_member_cap BEFORE INSERT ON caracas_members
WHEN NOT EXISTS(SELECT 1 FROM caracas_members WHERE worker=NEW.worker)
 AND (SELECT count(*) FROM caracas_members)>=(SELECT seat_cap FROM caracas_job WHERE id=1)
BEGIN SELECT RAISE(IGNORE); END;
