-- A poster claim reserves one job and one fixed reward for the whole set.
ALTER TABLE market_tasks ADD COLUMN poster TEXT CHECK(poster IS NULL OR
 (json_valid(poster) AND json_type(poster,'$.count')='integer' AND json_extract(poster,'$.count') BETWEEN 1 AND 50));
CREATE TRIGGER market_poster_frozen BEFORE UPDATE OF poster ON market_tasks
 BEGIN SELECT RAISE(ABORT,'immutable poster brief'); END;
CREATE TABLE market_placements(
 id TEXT PRIMARY KEY NOT NULL,
 attempt TEXT NOT NULL REFERENCES market_attempts(id),
 digest TEXT NOT NULL UNIQUE CHECK(length(digest)=64),
 lat REAL NOT NULL CHECK(lat BETWEEN -90 AND 90),
 lng REAL NOT NULL CHECK(lng BETWEEN -180 AND 180),
 accuracy REAL NOT NULL CHECK(accuracy>0 AND accuracy<=100),
 taken INTEGER NOT NULL, uploaded INTEGER NOT NULL, permitted INTEGER NOT NULL CHECK(permitted=1),
 jpeg BLOB NOT NULL CHECK(typeof(jpeg)='blob' AND length(jpeg) BETWEEN 16 AND 1048576)
);
CREATE INDEX market_placement_attempt ON market_placements(attempt,uploaded,id);
CREATE TRIGGER market_placement_active BEFORE INSERT ON market_placements BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM market_attempts a JOIN market_tasks t ON t.id=a.task
  WHERE a.id=NEW.attempt AND a.state='claimed' AND t.state='claimed' AND t.poster IS NOT NULL
  AND NEW.taken>=a.created AND NEW.taken<a.expires AND NEW.uploaded<a.expires
  AND NEW.taken BETWEEN NEW.uploaded-600000 AND NEW.uploaded+30000
  AND (SELECT count(*) FROM market_placements p WHERE p.attempt=a.id)<json_extract(t.poster,'$.count'))
 THEN RAISE(ABORT,'poster claim changed') END;
END;
CREATE TRIGGER market_poster_submit BEFORE UPDATE OF state ON market_attempts WHEN NEW.state='submitted' AND
 EXISTS(SELECT 1 FROM market_tasks WHERE id=NEW.task AND poster IS NOT NULL) BEGIN
 SELECT CASE WHEN (SELECT count(*) FROM market_placements WHERE attempt=NEW.id)
   !=(SELECT json_extract(poster,'$.count') FROM market_tasks WHERE id=NEW.task)
 THEN RAISE(ABORT,'poster placements incomplete') END;
END;
