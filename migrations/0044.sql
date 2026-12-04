-- Existing files keep their object key and metadata. Only supported video
-- types may exceed the ordinary 64 MiB file size. New uploads use a receipt
-- to recover a successful draft when the final HTTP response was lost.
CREATE TABLE market_task_files_next (
 task TEXT PRIMARY KEY NOT NULL REFERENCES market_tasks(id) ON DELETE CASCADE,
 filename TEXT NOT NULL, mime TEXT NOT NULL,
 size INTEGER NOT NULL CHECK(typeof(size)='integer' AND size BETWEEN 1 AND 900000000 AND
   (size<=67108864 OR mime IN ('video/mp4','video/quicktime','video/webm','video/3gpp','video/3gpp2'))),
 upload_id TEXT UNIQUE
);
INSERT INTO market_task_files_next(task,filename,mime,size) SELECT task,filename,mime,size FROM market_task_files;
DROP TABLE market_task_files;
ALTER TABLE market_task_files_next RENAME TO market_task_files;

-- No checkout, public media or reward can refer to this temporary metadata.
CREATE TABLE market_video_uploads (
 id TEXT PRIMARY KEY NOT NULL, owner TEXT NOT NULL REFERENCES workers(id),
 request_key TEXT NOT NULL, draft TEXT NOT NULL, bytes INTEGER NOT NULL CHECK(typeof(bytes)='integer' AND bytes BETWEEN 32 AND 900000000),
 state TEXT NOT NULL CHECK(state IN ('open','finishing','discard')), expires INTEGER NOT NULL,
 lease TEXT, lease_until INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX market_video_upload_request ON market_video_uploads(owner,request_key) WHERE state!='discard';
CREATE INDEX market_video_upload_expiry ON market_video_uploads(state,expires);
