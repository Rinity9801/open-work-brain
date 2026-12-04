-- Widen the size check without interrupting transfers already staged in object storage.
CREATE TABLE impression_uploads_next (
 id TEXT PRIMARY KEY NOT NULL,
 worker TEXT NOT NULL REFERENCES workers(id),
 client_key TEXT NOT NULL,
 bytes INTEGER NOT NULL CHECK(bytes BETWEEN 32 AND 900000000),
 state TEXT NOT NULL CHECK(state IN ('open','finishing','discard')),
 expires INTEGER NOT NULL,
 lease TEXT,
 lease_until INTEGER NOT NULL DEFAULT 0
);
INSERT INTO impression_uploads_next (id,worker,client_key,bytes,state,expires,lease,lease_until)
 SELECT id,worker,client_key,bytes,state,expires,lease,lease_until FROM impression_uploads;
DROP TABLE impression_uploads;
ALTER TABLE impression_uploads_next RENAME TO impression_uploads;
CREATE UNIQUE INDEX impression_upload_active_worker ON impression_uploads(worker) WHERE state!='discard';
CREATE INDEX impression_upload_expiry ON impression_uploads(state,expires);
