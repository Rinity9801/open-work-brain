CREATE TABLE caracas_demo_seat(id INTEGER PRIMARY KEY CHECK(id=1),worker TEXT NOT NULL UNIQUE REFERENCES workers(id),created INTEGER NOT NULL);
CREATE TABLE caracas_demo_winner(id TEXT PRIMARY KEY NOT NULL,slot INTEGER NOT NULL UNIQUE CHECK(slot=1),worker TEXT NOT NULL REFERENCES caracas_demo_seat(worker),digest TEXT NOT NULL,model TEXT NOT NULL,approved_at INTEGER NOT NULL);
CREATE TRIGGER demo_credit_verified BEFORE INSERT ON demo_credit BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM caracas_demo_winner w WHERE w.id=NEW.capture AND w.worker=NEW.worker)
 THEN RAISE(ABORT,'no verified demo winner') END;
END;
