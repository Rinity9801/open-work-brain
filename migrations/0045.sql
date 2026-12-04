-- Removal is independent of settlement. A claimed job may still be submitted,
-- reviewed and credited. Expiry/rejection may reopen its work state, but
-- workers cannot acquire a new claim after removal, even in a racing request.
CREATE TABLE market_removals (
 task TEXT PRIMARY KEY NOT NULL REFERENCES market_tasks(id),
 at INTEGER NOT NULL,
 admin TEXT NOT NULL REFERENCES workers(id)
);
CREATE TRIGGER market_no_new_claim_after_removal BEFORE INSERT ON market_attempts
WHEN EXISTS(SELECT 1 FROM market_removals WHERE task=NEW.task)
BEGIN SELECT RAISE(ABORT,'task not available'); END;
