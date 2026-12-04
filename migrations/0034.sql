-- New requester invoices promise only their own principal. A verified mint deposit
-- must still cover the entire reward before publication. The operator's existing
-- reservations (including all earlier market holds) and network fees stay capped.
-- D1 applies each migration in one transaction. All inbound FKs to these tables
-- are NO ACTION. Defer validation until the original names and rows are restored.
PRAGMA defer_foreign_keys=ON;

CREATE TABLE m34_tasks AS SELECT * FROM market_tasks;
CREATE TABLE m34_deposits AS SELECT * FROM market_deposits;
CREATE TABLE m34_holds AS SELECT * FROM market_reward_holds;
DROP TABLE market_reward_holds;
DROP TABLE market_deposits;
DROP TABLE market_tasks;

-- The maximum is the largest safe integer for whole sats in JavaScript.
CREATE TABLE market_tasks(
 id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES workers(id), title TEXT NOT NULL, details TEXT NOT NULL,
 reward INTEGER NOT NULL CHECK(typeof(reward)='integer' AND reward BETWEEN 1 AND 9007199254740991),
 state TEXT NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','published','claimed','submitted','completed')),
 created INTEGER NOT NULL, published INTEGER, request_key TEXT UNIQUE NOT NULL,
 link TEXT, filename TEXT, mime TEXT, attachment BLOB, poster TEXT CHECK(poster IS NULL OR
 (json_valid(poster) AND json_type(poster,'$.count')='integer' AND json_extract(poster,'$.count') BETWEEN 1 AND 50)),
 CHECK((filename IS NULL)=(mime IS NULL) AND (filename IS NULL)=(attachment IS NULL)), CHECK(length(attachment)<=1048576)
);
CREATE TABLE market_deposits(
 task TEXT PRIMARY KEY REFERENCES market_tasks(id),amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND amount BETWEEN 1 AND 9007199254740991),
 state TEXT NOT NULL CHECK(state IN ('open','minting','funded')),quote_enc TEXT NOT NULL,invoice TEXT UNIQUE NOT NULL,
 payment_hash TEXT UNIQUE NOT NULL,expiry INTEGER NOT NULL,outputs_enc TEXT,created INTEGER NOT NULL,
 CHECK((state='open')=(outputs_enc IS NULL))
);
CREATE TABLE market_reward_holds(
 task TEXT PRIMARY KEY NOT NULL REFERENCES market_tasks(id),
 amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND amount BETWEEN 1 AND 9007199254740991),
 state TEXT NOT NULL DEFAULT 'held' CHECK(state IN ('held','credited')),
 operator_reserved INTEGER NOT NULL DEFAULT 0 CHECK(operator_reserved IN (0,1))
);

INSERT INTO market_tasks SELECT * FROM m34_tasks;
INSERT INTO market_deposits SELECT * FROM m34_deposits;
INSERT INTO market_reward_holds(task,amount,state,operator_reserved)
 SELECT task,amount,state,1 FROM m34_holds;
DROP TABLE m34_holds;
DROP TABLE m34_deposits;
DROP TABLE m34_tasks;

-- Restore the indexes and triggers attached to rebuilt tables. Triggers attached to
-- other tables and all child foreign keys continue to refer to their original names.
CREATE INDEX market_listing ON market_tasks(state,published);
CREATE INDEX market_owner ON market_tasks(owner,created);
CREATE TRIGGER market_deposit_start BEFORE INSERT ON market_deposits BEGIN
 SELECT CASE WHEN NEW.state!='open' OR NOT EXISTS(SELECT 1 FROM market_tasks WHERE id=NEW.task AND state='draft' AND reward=NEW.amount)
 OR EXISTS(SELECT 1 FROM wallet_funding WHERE payment_hash=NEW.payment_hash) THEN RAISE(ABORT,'invalid task deposit') END;
END;
CREATE TRIGGER market_deposit_flow BEFORE UPDATE ON market_deposits BEGIN
 SELECT CASE WHEN OLD.task IS NOT NEW.task OR OLD.amount IS NOT NEW.amount OR OLD.quote_enc IS NOT NEW.quote_enc OR OLD.invoice IS NOT NEW.invoice OR OLD.payment_hash IS NOT NEW.payment_hash OR OLD.expiry IS NOT NEW.expiry OR OLD.created IS NOT NEW.created OR (OLD.outputs_enc IS NOT NULL AND OLD.outputs_enc IS NOT NEW.outputs_enc) OR NOT ((OLD.state='open' AND NEW.state='minting') OR (OLD.state='minting' AND NEW.state='funded')) THEN RAISE(ABORT,'invalid task deposit transition') END;
END;
CREATE TRIGGER market_deposit_publish AFTER UPDATE OF state ON market_deposits WHEN NEW.state='funded' BEGIN
 SELECT CASE WHEN (SELECT COALESCE(SUM(amount),0) FROM wallet_proofs WHERE origin='market:'||NEW.task AND state='unspent')!=NEW.amount THEN RAISE(ABORT,'task funding mismatch') END;
 UPDATE market_tasks SET state='published',published=unixepoch()*1000 WHERE id=NEW.task AND state='draft';
 SELECT CASE WHEN changes()!=1 THEN RAISE(ABORT,'task already published') END;
END;
CREATE TRIGGER market_publish_guard BEFORE UPDATE OF state ON market_tasks WHEN OLD.state='draft' AND NEW.state!='draft' BEGIN
 SELECT CASE WHEN NEW.state!='published' OR NOT EXISTS(SELECT 1 FROM market_deposits WHERE task=NEW.id AND state='funded' AND amount=NEW.reward) THEN RAISE(ABORT,'unpaid task') END;
END;
CREATE TRIGGER market_budget_frozen BEFORE UPDATE OF reward,owner,request_key ON market_tasks BEGIN SELECT RAISE(ABORT,'immutable task reward'); END;
CREATE TRIGGER market_checkout_hold AFTER INSERT ON market_deposits BEGIN
 INSERT INTO market_reward_holds(task,amount) VALUES(NEW.task,NEW.amount);
END;
CREATE TRIGGER market_hold_kept BEFORE DELETE ON market_reward_holds BEGIN SELECT RAISE(ABORT,'immutable reward hold'); END;
CREATE TRIGGER market_hold_convert BEFORE UPDATE ON market_reward_holds BEGIN
 SELECT CASE WHEN NEW.task IS NOT OLD.task OR NEW.amount IS NOT OLD.amount OR NEW.operator_reserved!=OLD.operator_reserved OR OLD.state!='held' OR NEW.state!='credited'
 OR NOT EXISTS(SELECT 1 FROM market_attempts WHERE task=NEW.task AND state='accepted')
 THEN RAISE(ABORT,'invalid hold conversion') END;
END;
CREATE TRIGGER market_poster_frozen BEFORE UPDATE OF poster ON market_tasks
 BEGIN SELECT RAISE(ABORT,'immutable poster brief'); END;
CREATE TRIGGER market_hold_guard BEFORE INSERT ON market_reward_holds BEGIN
 SELECT CASE WHEN NEW.state!='held' OR NEW.operator_reserved!=0
 OR EXISTS(SELECT 1 FROM market_reward_holds WHERE task=NEW.task)
 OR NEW.amount IS NOT (SELECT reward FROM market_tasks WHERE id=NEW.task)
 OR NEW.amount IS NOT (SELECT amount FROM market_deposits WHERE task=NEW.task)
 THEN RAISE(ABORT,'market reward mismatch') END;
END;
CREATE TRIGGER campaign_market_hash BEFORE INSERT ON market_deposits WHEN EXISTS(SELECT 1 FROM campaign_deposits WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER bundle_hash_market_deposits BEFORE INSERT ON market_deposits WHEN EXISTS(SELECT 1 FROM bundle_deposits WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER room_hash_market_deposits BEFORE INSERT ON market_deposits WHEN EXISTS(SELECT 1 FROM room_deposits WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER final_hash_market_deposits BEFORE INSERT ON market_deposits WHEN EXISTS(SELECT 1 FROM poster_topup WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER impression_hash_market_deposits BEFORE INSERT ON market_deposits WHEN EXISTS(SELECT 1 FROM impression_deposit WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER tester_hash_market_deposits BEFORE INSERT ON market_deposits WHEN EXISTS(SELECT 1 FROM tester_deposit WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;
CREATE TRIGGER extra250_hash_market_deposits BEFORE INSERT ON market_deposits WHEN EXISTS(SELECT 1 FROM poster_250 WHERE payment_hash=NEW.payment_hash) BEGIN SELECT RAISE(ABORT,'invoice already used'); END;

-- Protect the funding record that supports a worker's later credit.
CREATE TRIGGER market_deposit_kept BEFORE DELETE ON market_deposits
 BEGIN SELECT RAISE(ABORT,'permanent task deposit'); END;

-- The same evidence identifies a new requester-backed submission both in the
-- insertion guard and in the ongoing ledger. A mission name alone cannot waive a cap.
CREATE VIEW market_requester_credits AS
 SELECT a.id,a.worker,'posted:'||a.task AS mission,h.amount
 FROM market_attempts a
 JOIN market_reward_holds h ON h.task=a.task AND h.state='credited' AND h.operator_reserved=0
 JOIN market_deposits d ON d.task=a.task AND d.state='funded' AND d.amount=h.amount
 JOIN market_tasks t ON t.id=a.task AND t.reward=h.amount
 WHERE a.state='accepted';

DROP VIEW lifetime_committed;
CREATE VIEW lifetime_committed AS SELECT
 COALESCE((SELECT SUM(s.amount) FROM submissions s WHERE s.state IN ('pending','accepted')
   AND NOT EXISTS(SELECT 1 FROM market_requester_credits c
    WHERE c.id=s.id AND c.worker=s.worker AND c.mission=s.mission AND c.amount=s.amount)),0)
 + COALESCE((SELECT SUM(amount) FROM market_reward_holds WHERE state='held' AND operator_reserved=1),0)
 + COALESCE((SELECT SUM(sats) FROM network_fee_reserves),0)
 + COALESCE((SELECT CASE WHEN EXISTS(SELECT 1 FROM bundle_deposits WHERE state='funded')
 THEN unit_sats*(51-(SELECT count(*) FROM campaign_credit)-(SELECT count(*) FROM demo_credit))
 ELSE total_sats END FROM bundle_price WHERE id=1),0)
 + COALESCE((SELECT CASE WHEN EXISTS(SELECT 1 FROM room_deposits WHERE state='funded')
 THEN (25-(SELECT count(*) FROM room_credits))*unit_sats ELSE total_sats END FROM room_price),0)
 + COALESCE((SELECT amount FROM poster_topup),0)
 + COALESCE((SELECT amount-(SELECT count(*) FROM impression_answers WHERE state='accepted')*(amount/5) FROM impression_deposit),0)
 + COALESCE((SELECT amount-(SELECT count(*) FROM tester_credits)*(amount/10) FROM tester_deposit),0)
 + COALESCE((SELECT amount FROM poster_250),0) AS sats;

DROP TRIGGER reward_cap;
CREATE TRIGGER reward_cap BEFORE INSERT ON submissions BEGIN
 SELECT CASE WHEN NEW.state!='pending' OR NEW.amount IS NOT (SELECT reward FROM missions WHERE id=NEW.mission)
 OR (NOT EXISTS(SELECT 1 FROM market_requester_credits c
      WHERE c.id=NEW.id AND c.worker=NEW.worker AND c.mission=NEW.mission AND c.amount=NEW.amount)
     AND (SELECT sats FROM lifetime_committed)+NEW.amount>(SELECT sats FROM lifetime_limit))
 THEN RAISE(ABORT,'lifetime reward cap') END;
END;
