CREATE TABLE place_policy(
 id INTEGER PRIMARY KEY CHECK(id=1), revision TEXT NOT NULL UNIQUE, venue TEXT NOT NULL,
 lat REAL NOT NULL CHECK(lat BETWEEN -90 AND 90), lng REAL NOT NULL CHECK(lng BETWEEN -180 AND 180),
 radius REAL NOT NULL CHECK(radius BETWEEN 5 AND 500)
);
CREATE TABLE place_reviews(
 submission TEXT PRIMARY KEY REFERENCES submissions(id), revision TEXT NOT NULL,
 verdict TEXT NOT NULL CHECK(verdict IN ('approved','manual')), reason TEXT NOT NULL,
 fingerprint TEXT, at INTEGER NOT NULL
);
CREATE UNIQUE INDEX one_approved_scene ON place_reviews(fingerprint) WHERE verdict='approved';
CREATE TRIGGER place_credit AFTER INSERT ON place_reviews WHEN NEW.verdict='approved' BEGIN
 UPDATE submissions SET state='accepted',reviewed=NEW.at WHERE id=NEW.submission AND mission='place' AND state='pending';
 SELECT CASE WHEN changes()!=1 THEN RAISE(ABORT,'review changed') END;
END;
