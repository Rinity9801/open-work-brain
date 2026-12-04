-- If GPS retention ends while a poster is still being checked, hold only
-- the coarse map cell until its verdict. Pending cells are never served.
CREATE TABLE pending_poster_map_cells(
 capture TEXT PRIMARY KEY REFERENCES caracas_captures(id) ON DELETE CASCADE,
 lat REAL NOT NULL, lng REAL NOT NULL
);
CREATE TRIGGER remember_pending_poster_cell BEFORE UPDATE OF lat,lng ON caracas_captures
WHEN NEW.state IN ('checking','pass','review') AND NEW.lat IS NULL AND NEW.lng IS NULL
 AND OLD.lat BETWEEN -90 AND 90 AND OLD.lng BETWEEN -180 AND 180 BEGIN
 INSERT OR IGNORE INTO pending_poster_map_cells VALUES(NEW.id,round(OLD.lat,1),round(OLD.lng,1));
END;
CREATE TRIGGER complete_pending_poster_cell AFTER INSERT ON campaign_credit BEGIN
 INSERT OR IGNORE INTO poster_map_cells(capture,lat,lng)
 SELECT capture,lat,lng FROM pending_poster_map_cells WHERE capture=NEW.capture;
 DELETE FROM pending_poster_map_cells WHERE capture=NEW.capture;
END;
CREATE TRIGGER forget_pending_poster_cell AFTER UPDATE OF state ON caracas_captures WHEN NEW.state='rejected' BEGIN
 DELETE FROM pending_poster_map_cells WHERE capture=NEW.id;
END;
