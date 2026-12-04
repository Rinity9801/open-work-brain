CREATE TABLE market_tasks(
 id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES workers(id), title TEXT NOT NULL, details TEXT NOT NULL,
 reward INTEGER NOT NULL CHECK(typeof(reward)='integer' AND reward BETWEEN 1 AND 10000),
 state TEXT NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','published','claimed','submitted','completed')),
 created INTEGER NOT NULL, published INTEGER, request_key TEXT UNIQUE NOT NULL,
 link TEXT, filename TEXT, mime TEXT, attachment BLOB,
 CHECK((filename IS NULL)=(mime IS NULL) AND (filename IS NULL)=(attachment IS NULL)), CHECK(length(attachment)<=1048576)
);
CREATE INDEX market_listing ON market_tasks(state,published);
CREATE INDEX market_owner ON market_tasks(owner,created);
CREATE TABLE market_deposits(
 task TEXT PRIMARY KEY REFERENCES market_tasks(id),amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND amount BETWEEN 1 AND 10000),
 state TEXT NOT NULL CHECK(state IN ('open','minting','funded')),quote_enc TEXT NOT NULL,invoice TEXT UNIQUE NOT NULL,
 payment_hash TEXT UNIQUE NOT NULL,expiry INTEGER NOT NULL,outputs_enc TEXT,created INTEGER NOT NULL,
 CHECK((state='open')=(outputs_enc IS NULL))
);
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
DROP TRIGGER wallet_proof_issue;
CREATE TRIGGER wallet_proof_issue BEFORE INSERT ON wallet_proofs BEGIN
 SELECT CASE WHEN NEW.state IS NOT 'unspent' OR NEW.payout IS NOT NULL OR NOT (
      EXISTS(SELECT 1 FROM wallet_funding WHERE id=NEW.origin AND status='minting')
      OR EXISTS(SELECT 1 FROM wallet_payouts WHERE id=NEW.origin AND state IN ('reserved','pending'))
      OR EXISTS(SELECT 1 FROM market_deposits WHERE task=substr(NEW.origin,8) AND NEW.origin='market:'||task AND state='minting'))
 THEN RAISE(ABORT,'proof origin') END;
END;
CREATE TABLE market_rate(bucket TEXT PRIMARY KEY,n INTEGER NOT NULL,until_ms INTEGER NOT NULL);
CREATE INDEX market_rate_expiry ON market_rate(until_ms);
CREATE TABLE market_sync(task TEXT PRIMARY KEY REFERENCES market_deposits(task),next_check INTEGER NOT NULL);
