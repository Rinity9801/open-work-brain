-- Accepted rewards remain in the lifetime count after withdrawal. Pending rewards reserve headroom.
CREATE TABLE network_fee_reserves (
  payment TEXT PRIMARY KEY NOT NULL,
  sats INTEGER NOT NULL CHECK(typeof(sats)='integer' AND sats>=0 AND sats<=10000)
);
CREATE VIEW lifetime_committed AS SELECT
  COALESCE((SELECT SUM(amount) FROM submissions WHERE state IN ('accepted','pending')),0)
  + COALESCE((SELECT SUM(sats) FROM network_fee_reserves),0) AS sats;
CREATE TRIGGER reward_cap BEFORE INSERT ON submissions BEGIN
  SELECT CASE WHEN NEW.state!='pending' OR NEW.amount!=(SELECT reward FROM missions WHERE id=NEW.mission) OR
    (SELECT sats FROM lifetime_committed)+NEW.amount>10000 THEN RAISE(ABORT,'lifetime reward cap') END;
END;
CREATE TRIGGER immutable_reward BEFORE UPDATE OF amount,worker,mission ON submissions BEGIN SELECT RAISE(ABORT,'immutable reward'); END;
CREATE TRIGGER terminal_reward BEFORE UPDATE OF state ON submissions WHEN OLD.state!='pending' OR NEW.state NOT IN ('accepted','declined') BEGIN SELECT RAISE(ABORT,'terminal reward'); END;
CREATE TRIGGER preserve_reward BEFORE DELETE ON submissions WHEN OLD.state IN ('pending','accepted') BEGIN SELECT RAISE(ABORT,'committed reward'); END;
CREATE TRIGGER fee_cap BEFORE INSERT ON network_fee_reserves WHEN (SELECT sats FROM lifetime_committed)+NEW.sats>10000 BEGIN SELECT RAISE(ABORT,'lifetime fee cap'); END;
-- A quote's worst-case fees are reserved before payment. Keep the conservative charge permanently.
CREATE TRIGGER immutable_fee BEFORE UPDATE ON network_fee_reserves BEGIN SELECT RAISE(ABORT,'immutable fee'); END;
CREATE TRIGGER preserve_fee BEFORE DELETE ON network_fee_reserves BEGIN SELECT RAISE(ABORT,'committed fee'); END;
