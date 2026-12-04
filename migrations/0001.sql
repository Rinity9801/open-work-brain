PRAGMA foreign_keys=ON;
CREATE TABLE workers(id TEXT PRIMARY KEY, token_hash TEXT UNIQUE NOT NULL, created INTEGER NOT NULL);
CREATE TABLE missions(id TEXT PRIMARY KEY,level INTEGER NOT NULL CHECK(level BETWEEN 1 AND 3),title TEXT NOT NULL,brief TEXT NOT NULL,reward INTEGER NOT NULL CHECK(reward>0),budget INTEGER NOT NULL DEFAULT 0 CHECK(budget>=0));
INSERT INTO missions(id,level,title,brief,reward) VALUES
('place',1,'Map a public place','Photograph a landmark, market or bus stop from a safe public spot. Leave people and private homes out of the frame.',10),
('book',2,'Scan a book page','Use a public-domain book or a page you have permission to share. Keep all four corners visible.',20),
('nuance',3,'Share a local custom','How do people greet an elder where you live? Describe a specific example without naming anyone.',30);
CREATE TABLE submissions(id TEXT PRIMARY KEY,worker TEXT NOT NULL REFERENCES workers,mission TEXT NOT NULL REFERENCES missions,amount INTEGER NOT NULL,state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','accepted','declined')),stamp INTEGER NOT NULL,body TEXT NOT NULL,photo BLOB,hash TEXT UNIQUE NOT NULL,reviewed INTEGER);
CREATE INDEX sub_by_worker ON submissions(worker,stamp);
CREATE TRIGGER reserve_task BEFORE INSERT ON submissions BEGIN
 SELECT CASE WHEN (SELECT budget FROM missions WHERE id=NEW.mission)<NEW.amount THEN RAISE(ABORT,'unfunded') END;
 SELECT CASE WHEN NEW.mission='book' AND (SELECT count(*) FROM submissions WHERE worker=NEW.worker AND mission='place' AND state='accepted')<3 THEN RAISE(ABORT,'locked') END;
 SELECT CASE WHEN NEW.mission='nuance' AND (SELECT count(*) FROM submissions WHERE worker=NEW.worker AND mission='book' AND state='accepted')<10 THEN RAISE(ABORT,'locked') END;
 SELECT CASE WHEN (SELECT count(*) FROM submissions WHERE worker=NEW.worker AND state='pending')>=3 THEN RAISE(ABORT,'pending limit') END;
 UPDATE missions SET budget=budget-NEW.amount WHERE id=NEW.mission;
END;
CREATE TRIGGER release_rejected AFTER UPDATE OF state ON submissions WHEN OLD.state='pending' AND NEW.state='declined' BEGIN UPDATE missions SET budget=budget+NEW.amount WHERE id=NEW.mission; END;
