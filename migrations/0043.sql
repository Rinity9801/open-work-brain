-- Existing one-MiB task blobs, payment journals and their constraints stay intact.
CREATE TABLE market_task_files (
 task TEXT PRIMARY KEY NOT NULL REFERENCES market_tasks(id) ON DELETE CASCADE,
 filename TEXT NOT NULL, mime TEXT NOT NULL,
 size INTEGER NOT NULL CHECK(typeof(size)='integer' AND size BETWEEN 1 AND 67108864)
);
-- An interrupted request can leave a private object without a draft. Keep a
-- receipt until either the draft commits or the object is successfully deleted.
CREATE TABLE market_file_staging (id TEXT PRIMARY KEY NOT NULL, created INTEGER NOT NULL);
CREATE INDEX market_file_staging_age ON market_file_staging(created);
