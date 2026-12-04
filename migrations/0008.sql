-- Progress includes previously accepted work. Pending and declined tasks never unlock a level.
CREATE VIEW worker_progress AS SELECT w.id AS worker,
 CASE WHEN NOT EXISTS(SELECT 1 FROM submissions s WHERE s.worker=w.id AND s.mission='place' AND s.state='accepted') THEN 1
 WHEN (SELECT count(*) FROM submissions s WHERE s.worker=w.id AND s.mission='book' AND s.state='accepted')<10 THEN 2
 ELSE 3 END AS level FROM workers w;
DROP TRIGGER reserve_task;
CREATE TRIGGER reserve_task BEFORE INSERT ON submissions BEGIN
 SELECT CASE WHEN (SELECT budget FROM missions WHERE id=NEW.mission)<NEW.amount THEN RAISE(ABORT,'unfunded') END;
 SELECT CASE WHEN NEW.mission='book' AND (SELECT level FROM worker_progress WHERE worker=NEW.worker)<2 THEN RAISE(ABORT,'locked') END;
 SELECT CASE WHEN NEW.mission='nuance' AND (SELECT level FROM worker_progress WHERE worker=NEW.worker)<3 THEN RAISE(ABORT,'locked') END;
 SELECT CASE WHEN (SELECT count(*) FROM submissions WHERE worker=NEW.worker AND state='pending')>=3 THEN RAISE(ABORT,'pending limit') END;
 UPDATE missions SET budget=budget-NEW.amount WHERE id=NEW.mission;
END;
