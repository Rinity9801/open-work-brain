-- Zero schedules both existing and newly approved opted-in captures. A negative
-- due time withholds a thumbnail. Positive values lease work or delay retries.
ALTER TABLE caracas_captures ADD COLUMN gallery_next_ms INTEGER NOT NULL DEFAULT 0;
ALTER TABLE caracas_captures ADD COLUMN gallery_attempts INTEGER NOT NULL DEFAULT 0;
CREATE INDEX caracas_gallery_due ON caracas_captures(gallery_next_ms,uploaded DESC,id)
 WHERE state='approved' AND gallery_ok=1 AND jpeg IS NOT NULL;
