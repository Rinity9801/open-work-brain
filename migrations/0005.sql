CREATE TABLE wallet_receipts(payout TEXT PRIMARY KEY NOT NULL REFERENCES wallet_payouts(id), checked INTEGER NOT NULL);
CREATE TRIGGER receipt_only_after_payment BEFORE INSERT ON wallet_receipts WHEN (SELECT state FROM wallet_payouts WHERE id=NEW.payout) IS NOT 'paid' BEGIN SELECT RAISE(ABORT,'receipt without settlement'); END;
