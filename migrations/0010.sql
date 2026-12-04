-- Reserve the advertised reward when checkout first records a real invoice, before
-- the requester can see that invoice. An expired but still settleable invoice
-- continues to reserve room. A clock timestamp alone cannot release its hold.
CREATE TABLE market_reward_holds(
 task TEXT PRIMARY KEY NOT NULL REFERENCES market_tasks(id),
 amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND amount BETWEEN 1 AND 4000),
 state TEXT NOT NULL DEFAULT 'held' CHECK(state IN ('held','credited'))
);
DROP VIEW lifetime_committed;
CREATE VIEW lifetime_committed AS SELECT
 COALESCE((SELECT SUM(amount) FROM submissions WHERE state IN ('pending','accepted')),0)
 + COALESCE((SELECT SUM(amount) FROM market_reward_holds WHERE state='held'),0)
 + COALESCE((SELECT SUM(sats) FROM network_fee_reserves),0) AS sats;

CREATE TRIGGER market_hold_guard BEFORE INSERT ON market_reward_holds BEGIN
 SELECT CASE WHEN NEW.state!='held' OR NEW.amount IS NOT (SELECT reward FROM market_tasks WHERE id=NEW.task)
 OR NEW.amount IS NOT (SELECT amount FROM market_deposits WHERE task=NEW.task) THEN RAISE(ABORT,'market reward mismatch') END;
 SELECT CASE WHEN (SELECT sats FROM lifetime_committed)+NEW.amount>10000 THEN RAISE(ABORT,'market lifetime cap') END;
 SELECT CASE WHEN COALESCE((SELECT SUM(h.amount) FROM market_reward_holds h JOIN market_deposits d ON d.task=h.task
      WHERE d.state IN ('open','minting')),0)+NEW.amount>4000 AND
      (SELECT state FROM market_deposits WHERE task=NEW.task) IN ('open','minting')
      THEN RAISE(ABORT,'outstanding invoice cap') END;
END;
CREATE TRIGGER market_checkout_hold AFTER INSERT ON market_deposits BEGIN
 INSERT INTO market_reward_holds(task,amount) VALUES(NEW.task,NEW.amount);
END;
INSERT INTO market_reward_holds(task,amount) SELECT task,amount FROM market_deposits;
CREATE TRIGGER market_hold_kept BEFORE DELETE ON market_reward_holds BEGIN SELECT RAISE(ABORT,'immutable reward hold'); END;

CREATE TABLE market_attempts(
 id TEXT PRIMARY KEY NOT NULL,
 task TEXT NOT NULL REFERENCES market_tasks(id),
 worker TEXT NOT NULL REFERENCES workers(id),
 state TEXT NOT NULL CHECK(state IN ('claimed','submitted','accepted','rejected','expired')),
 created INTEGER NOT NULL,
 expires INTEGER NOT NULL CHECK(expires>created),
 answer TEXT,
 submitted INTEGER,
 decided INTEGER,
 CHECK((state IN ('claimed','expired') AND answer IS NULL AND submitted IS NULL)
    OR (state IN ('submitted','accepted','rejected') AND typeof(answer)='text' AND length(trim(answer)) BETWEEN 1 AND 4000 AND typeof(submitted)='integer' AND submitted>=created AND submitted<expires)),
 CHECK((decided IS NULL)=(state IN ('claimed','submitted')))
);
CREATE UNIQUE INDEX market_single_winner ON market_attempts(task) WHERE state IN ('claimed','submitted','accepted');
CREATE INDEX market_attempt_expiry ON market_attempts(expires) WHERE state='claimed';
CREATE INDEX market_worker_history ON market_attempts(task,worker,created DESC);
CREATE TRIGGER market_attempt_add BEFORE INSERT ON market_attempts BEGIN
 SELECT CASE WHEN NEW.state!='claimed' OR NOT EXISTS(
 SELECT 1 FROM market_tasks t JOIN market_deposits d ON d.task=t.id JOIN market_reward_holds h ON h.task=t.id
 WHERE t.id=NEW.task AND t.owner!=NEW.worker AND t.state='published' AND d.state='funded' AND h.state='held'
 AND h.amount=t.reward AND h.amount=d.amount) THEN RAISE(ABORT,'task not available') END;
 SELECT CASE WHEN (SELECT COUNT(*) FROM market_attempts WHERE worker=NEW.worker AND state='claimed')>=3 THEN RAISE(ABORT,'finish an open claim first') END;
END;
CREATE TRIGGER market_attempt_start AFTER INSERT ON market_attempts BEGIN
 UPDATE market_tasks SET state='claimed' WHERE id=NEW.task;
END;
CREATE TRIGGER market_attempt_flow BEFORE UPDATE ON market_attempts BEGIN
 SELECT CASE WHEN NEW.id IS NOT OLD.id OR NEW.task IS NOT OLD.task OR NEW.worker IS NOT OLD.worker
 OR NEW.created IS NOT OLD.created OR NEW.expires IS NOT OLD.expires
 OR (OLD.answer IS NOT NULL AND (NEW.answer IS NOT OLD.answer OR NEW.submitted IS NOT OLD.submitted))
 OR NOT ((OLD.state='claimed' AND NEW.state IN ('expired','submitted'))
 OR (OLD.state='submitted' AND NEW.state IN ('rejected','accepted')))
 THEN RAISE(ABORT,'invalid work transition') END;
END;
CREATE TRIGGER market_attempt_submitted AFTER UPDATE OF state ON market_attempts WHEN NEW.state='submitted' BEGIN
 UPDATE market_tasks SET state='submitted' WHERE id=NEW.task;
END;
CREATE TRIGGER market_attempt_reopen AFTER UPDATE OF state ON market_attempts WHEN NEW.state IN ('expired','rejected') BEGIN
 UPDATE market_tasks SET state='published' WHERE id=NEW.task;
END;
CREATE TRIGGER market_hold_convert BEFORE UPDATE ON market_reward_holds BEGIN
 SELECT CASE WHEN NEW.task IS NOT OLD.task OR NEW.amount IS NOT OLD.amount OR OLD.state!='held' OR NEW.state!='credited'
 OR NOT EXISTS(SELECT 1 FROM market_attempts WHERE task=NEW.task AND state='accepted')
 THEN RAISE(ABORT,'invalid hold conversion') END;
END;

-- Accepted custom work reuses the existing wallet ledger, worker payout guard,
-- fees and lifetime cap. No reward is minted from the one-time bootstrap budget.
CREATE TRIGGER market_submission_only BEFORE INSERT ON submissions WHEN NEW.mission LIKE 'posted:%' BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM market_attempts a
 JOIN market_reward_holds h ON h.task=a.task JOIN market_deposits d ON d.task=a.task
 WHERE a.id=NEW.id AND a.worker=NEW.worker AND a.state='accepted' AND NEW.mission='posted:'||a.task
 AND d.state='funded' AND h.state='credited' AND NEW.amount=h.amount)
 THEN RAISE(ABORT,'private marketplace credit') END;
END;
-- A custom submission exists as pending only inside its atomic credit transaction.
-- Existing pending single-player reviews must never block an earned market credit.
DROP TRIGGER reserve_task;
CREATE TRIGGER reserve_task BEFORE INSERT ON submissions BEGIN
 SELECT CASE WHEN (SELECT budget FROM missions WHERE id=NEW.mission)<NEW.amount THEN RAISE(ABORT,'unfunded') END;
 SELECT CASE WHEN NEW.mission='book' AND (SELECT level FROM worker_progress WHERE worker=NEW.worker)<2 THEN RAISE(ABORT,'locked') END;
 SELECT CASE WHEN NEW.mission='nuance' AND (SELECT level FROM worker_progress WHERE worker=NEW.worker)<3 THEN RAISE(ABORT,'locked') END;
 SELECT CASE WHEN NEW.mission NOT LIKE 'posted:%' AND (SELECT count(*) FROM submissions WHERE worker=NEW.worker AND state='pending')>=3 THEN RAISE(ABORT,'pending limit') END;
 UPDATE missions SET budget=budget-NEW.amount WHERE id=NEW.mission;
END;
CREATE TRIGGER market_attempt_credit AFTER UPDATE OF state ON market_attempts WHEN NEW.state='accepted' BEGIN
 UPDATE market_reward_holds SET state='credited' WHERE task=NEW.task AND state='held';
 INSERT INTO missions(id,level,title,brief,reward,budget) SELECT 'posted:'||task,1,'Openwork task','Prepaid requester task',amount,amount FROM market_reward_holds WHERE task=NEW.task AND state='credited';
 INSERT INTO submissions(id,worker,mission,amount,stamp,body,hash)
 SELECT NEW.id,NEW.worker,'posted:'||NEW.task,amount,NEW.submitted,'{}','posted:'||NEW.id FROM market_reward_holds WHERE task=NEW.task;
 UPDATE submissions SET state='accepted',reviewed=NEW.decided WHERE id=NEW.id;
 UPDATE market_tasks SET state='completed' WHERE id=NEW.task;
END;
CREATE TRIGGER market_attempt_kept BEFORE DELETE ON market_attempts BEGIN SELECT RAISE(ABORT,'work history kept'); END;
