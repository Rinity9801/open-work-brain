CREATE TABLE caracas_job(
 id INTEGER PRIMARY KEY CHECK(id=1), owner TEXT REFERENCES workers(id), rule TEXT NOT NULL CHECK(json_valid(rule)),
 locked INTEGER NOT NULL DEFAULT 0 CHECK(locked IN (0,1)), revision INTEGER NOT NULL DEFAULT 0
);
INSERT INTO caracas_job(id,rule) VALUES(1,'{"city":"caracas","areas":[],"requester":"Leo L.","count":50}');
CREATE TABLE caracas_members(worker TEXT PRIMARY KEY REFERENCES workers(id), joined INTEGER NOT NULL);
CREATE TABLE caracas_captures(
 id TEXT PRIMARY KEY, worker TEXT NOT NULL REFERENCES caracas_members(worker), state TEXT NOT NULL CHECK(state IN ('checking','review','pass','rejected','approved')),
 lat REAL,lng REAL,accuracy REAL,taken INTEGER NOT NULL,uploaded INTEGER NOT NULL,checked INTEGER NOT NULL DEFAULT 0,
 jpeg BLOB,digest TEXT NOT NULL UNIQUE,reason TEXT NOT NULL DEFAULT '',model TEXT NOT NULL DEFAULT '',tries INTEGER NOT NULL DEFAULT 0,
 ai_consent INTEGER NOT NULL CHECK(ai_consent=1)
);
CREATE INDEX caracas_by_actor ON caracas_captures(worker,state);
CREATE TRIGGER caracas_capture_revision_ai AFTER INSERT ON caracas_captures BEGIN UPDATE caracas_job SET revision=revision+1 WHERE id=1;END;
CREATE TRIGGER caracas_capture_revision_au AFTER UPDATE OF state ON caracas_captures BEGIN UPDATE caracas_job SET revision=revision+1 WHERE id=1;END;
CREATE TRIGGER caracas_credit_approved BEFORE INSERT ON campaign_credit BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM caracas_captures c WHERE c.id=NEW.capture AND c.worker=NEW.worker AND c.state='approved')
 THEN RAISE(ABORT,'no approved placement') END;
END;
-- Freeze the already owner-approved photo pin. Refuse to infer a pin from a new submission.
CREATE TABLE caracas_demo_venue(id INTEGER PRIMARY KEY CHECK(id=1),lat REAL NOT NULL,lng REAL NOT NULL,radius REAL NOT NULL CHECK(radius>0 AND radius<=100));
INSERT INTO caracas_demo_venue(id,lat,lng,radius)
 SELECT 1,p.lat,p.lng,p.radius FROM place_policy p WHERE p.id=1 AND p.revision='keyes-owner-pin-v2' AND p.footprint IS NULL AND p.radius=60
 AND EXISTS(SELECT 1 FROM submissions WHERE mission='place' AND state='accepted' AND abs(json_extract(body,'$.position.lat')-p.lat)<0.000001 AND abs(json_extract(body,'$.position.lng')-p.lng)<0.000001);
CREATE TABLE caracas_demo_usage(bucket TEXT PRIMARY KEY,used INTEGER NOT NULL,until_ms INTEGER NOT NULL);
