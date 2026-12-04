DROP TRIGGER tester_credit_guard;
CREATE TRIGGER tester_credit_guard BEFORE INSERT ON tester_credits BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM workers WHERE id=NEW.worker)
 OR NOT EXISTS(SELECT 1 FROM tester_deposit WHERE state='funded') OR (SELECT count(*) FROM tester_credits)>=10
 OR EXISTS(SELECT 1 FROM room_credits WHERE digest=NEW.digest) OR EXISTS(SELECT 1 FROM caracas_demo_winner WHERE digest=NEW.digest)
 OR EXISTS(SELECT 1 FROM caracas_captures WHERE digest=NEW.digest)
 THEN RAISE(ABORT,'reward unavailable or repeated photo') END;
END;
