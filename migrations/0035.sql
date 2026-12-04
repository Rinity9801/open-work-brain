-- Each row fixes the blinded outputs for one oversized bearer note before exchange.
-- None of these notes enter the spendable wallet before the deposit is fully funded.
CREATE TABLE market_note_changes (
 task TEXT NOT NULL REFERENCES market_deposits(task),
 input_y TEXT PRIMARY KEY NOT NULL CHECK(length(input_y)=66),
 amount INTEGER NOT NULL CHECK(typeof(amount)='integer' AND amount>8192),
 outputs_enc TEXT NOT NULL,
 proofs_enc TEXT
);
CREATE INDEX market_note_changes_task ON market_note_changes(task);
CREATE TRIGGER market_note_changes_start BEFORE INSERT ON market_note_changes BEGIN
 SELECT CASE WHEN NEW.proofs_enc IS NOT NULL OR NOT EXISTS(
  SELECT 1 FROM market_deposits WHERE task=NEW.task AND state='minting' AND amount>=NEW.amount
 ) THEN RAISE(ABORT,'unavailable requester note') END;
END;
CREATE TRIGGER market_note_changes_complete BEFORE UPDATE ON market_note_changes BEGIN
 SELECT CASE WHEN NEW.task IS NOT OLD.task OR NEW.input_y IS NOT OLD.input_y OR NEW.amount IS NOT OLD.amount
 OR NEW.outputs_enc IS NOT OLD.outputs_enc OR OLD.proofs_enc IS NOT NULL OR NEW.proofs_enc IS NULL
 THEN RAISE(ABORT,'immutable requester note exchange') END;
END;
CREATE TRIGGER market_note_changes_keep BEFORE DELETE ON market_note_changes BEGIN SELECT RAISE(ABORT,'requester note exchange retained'); END;
-- Larger mint notes belong only to the encrypted exchange journal.
CREATE TRIGGER market_payout_denomination BEFORE INSERT ON wallet_proofs
 WHEN NEW.amount>8192 AND substr(NEW.origin,1,7)='market:' AND EXISTS(SELECT 1 FROM market_deposits WHERE task=substr(NEW.origin,8))
 BEGIN SELECT RAISE(ABORT,'requester note exceeds withdrawal denomination'); END;
