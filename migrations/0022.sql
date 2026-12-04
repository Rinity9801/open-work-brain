CREATE TABLE poster_topup(
 task TEXT PRIMARY KEY NOT NULL CHECK(task='venezuela-final-100'), amount INTEGER NOT NULL CHECK(amount>0),
 state TEXT NOT NULL CHECK(state IN ('open','minting','funded')),quote_enc TEXT NOT NULL,invoice TEXT UNIQUE NOT NULL,
 payment_hash TEXT UNIQUE NOT NULL,expiry INTEGER NOT NULL,outputs_enc TEXT,created INTEGER NOT NULL,
 CHECK((state='open')=(outputs_enc IS NULL))
);

DROP VIEW lifetime_committed;
CREATE VIEW lifetime_committed AS SELECT
 COALESCE((SELECT SUM(amount) FROM submissions WHERE state IN ('pending','accepted')),0)
 + COALESCE((SELECT SUM(amount) FROM market_reward_holds WHERE state='held'),0)
 + COALESCE((SELECT SUM(sats) FROM network_fee_reserves),0)
 + COALESCE((SELECT CASE WHEN EXISTS(SELECT 1 FROM bundle_deposits WHERE state='funded')
 THEN unit_sats*(51-(SELECT count(*) FROM campaign_credit)-(SELECT count(*) FROM demo_credit))
 ELSE total_sats END FROM bundle_price WHERE id=1),0)+ COALESCE((SELECT CASE WHEN EXISTS(SELECT 1 FROM room_deposits WHERE state='funded') THEN (25-(SELECT count(*) FROM room_credits))*unit_sats ELSE total_sats END FROM room_price),0) + COALESCE((SELECT amount FROM poster_topup),0) AS sats;
CREATE TRIGGER final_deposit_guard BEFORE INSERT ON poster_topup BEGIN
 SELECT CASE WHEN NEW.state!='open' OR NOT EXISTS(SELECT 1 FROM bundle_price WHERE unit_sats*100=NEW.amount) OR NOT EXISTS(SELECT 1 FROM bundle_deposits WHERE state='funded') OR NEW.amount+(SELECT sats FROM lifetime_committed)>(SELECT sats FROM lifetime_limit) OR EXISTS(SELECT 1 FROM room_deposits WHERE payment_hash=NEW.payment_hash)
 OR EXISTS(SELECT 1 FROM bundle_deposits WHERE payment_hash=NEW.payment_hash)
 OR EXISTS(SELECT 1 FROM market_deposits WHERE payment_hash=NEW.payment_hash)
 OR EXISTS(SELECT 1 FROM wallet_funding WHERE payment_hash=NEW.payment_hash)
 OR EXISTS(SELECT 1 FROM wallet_payouts WHERE payment_hash=NEW.payment_hash)
 THEN RAISE(ABORT,'invalid combined funding') END;
END;
CREATE TRIGGER final_hash_market_deposits BEFORE INSERT ON market_deposits WHEN EXISTS(SELECT 1 FROM poster_topup WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER final_hash_wallet_funding BEFORE INSERT ON wallet_funding WHEN EXISTS(SELECT 1 FROM poster_topup WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER final_hash_wallet_payouts BEFORE INSERT ON wallet_payouts WHEN EXISTS(SELECT 1 FROM poster_topup WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER final_deposit_kept BEFORE DELETE ON poster_topup BEGIN SELECT RAISE(ABORT,'permanent campaign reserve'); END;
CREATE TRIGGER final_deposit_flow BEFORE UPDATE ON poster_topup BEGIN
 SELECT CASE WHEN OLD.task IS NOT NEW.task OR OLD.amount IS NOT NEW.amount OR OLD.quote_enc IS NOT NEW.quote_enc OR OLD.invoice IS NOT NEW.invoice OR OLD.payment_hash IS NOT NEW.payment_hash OR OLD.expiry IS NOT NEW.expiry OR OLD.created IS NOT NEW.created OR (OLD.outputs_enc IS NOT NULL AND OLD.outputs_enc IS NOT NEW.outputs_enc) OR NOT ((OLD.state='open' AND NEW.state='minting') OR (OLD.state='minting' AND NEW.state='funded')) THEN RAISE(ABORT,'invalid campaign deposit transition') END;
END;
DROP TRIGGER wallet_proof_issue;
CREATE TRIGGER wallet_proof_issue BEFORE INSERT ON wallet_proofs BEGIN
 SELECT CASE WHEN NEW.state IS NOT 'unspent' OR NEW.payout IS NOT NULL OR NOT (
 EXISTS(SELECT 1 FROM wallet_funding WHERE id=NEW.origin AND status='minting')
 OR EXISTS(SELECT 1 FROM wallet_payouts WHERE id=NEW.origin AND state IN ('reserved','pending'))
 OR EXISTS(SELECT 1 FROM market_deposits WHERE NEW.origin='market:'||task AND state='minting')
 OR (NEW.origin='final:posters' AND EXISTS(SELECT 1 FROM poster_topup WHERE state='minting'))
 OR (NEW.origin IN ('room:rewards','room:fees') AND EXISTS(SELECT 1 FROM room_deposits WHERE state='minting'))
 OR (NEW.origin IN ('bundle:posters','bundle:demo','bundle:fees') AND EXISTS(SELECT 1 FROM bundle_deposits WHERE state='minting')))
 THEN RAISE(ABORT,'proof origin') END;
END;

CREATE TRIGGER final_hash_bundle BEFORE INSERT ON bundle_deposits WHEN EXISTS(SELECT 1 FROM poster_topup WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER final_hash_room BEFORE INSERT ON room_deposits WHEN EXISTS(SELECT 1 FROM poster_topup WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER final_funded AFTER UPDATE OF state ON poster_topup WHEN NEW.state='funded' BEGIN
 SELECT CASE WHEN NEW.amount!=(SELECT coalesce(sum(amount),0) FROM wallet_proofs WHERE origin='final:posters' AND state='unspent') THEN RAISE(ABORT,'poster funding not verified') END;
 UPDATE missions SET budget=budget+NEW.amount WHERE id='campaign:caracas-50-v1';
 SELECT CASE WHEN changes()!=1 THEN RAISE(ABORT,'missing campaign') END;
END;
DROP TRIGGER campaign_credit_guard;
CREATE TRIGGER campaign_credit_guard BEFORE INSERT ON campaign_credit BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM bundle_deposits WHERE state='funded')
 OR (SELECT count(*) FROM campaign_credit)>=(50+100*EXISTS(SELECT 1 FROM poster_topup WHERE state='funded')) THEN RAISE(ABORT,'no funded placements remaining') END;
END;
