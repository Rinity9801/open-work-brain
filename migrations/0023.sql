ALTER TABLE caracas_captures ADD COLUMN gallery_ok INTEGER NOT NULL DEFAULT 0 CHECK(gallery_ok IN (0,1));
CREATE TABLE poster_gallery(capture TEXT PRIMARY KEY REFERENCES caracas_captures(id),public_id TEXT NOT NULL UNIQUE,thumb BLOB NOT NULL);
CREATE TRIGGER gallery_expire AFTER UPDATE OF jpeg,gallery_ok,state ON caracas_captures WHEN NEW.jpeg IS NULL OR NEW.gallery_ok=0 OR NEW.state!='approved' BEGIN DELETE FROM poster_gallery WHERE capture=NEW.id; END;
