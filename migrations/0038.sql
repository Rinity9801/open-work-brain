-- Only temporary transfer metadata. No original filename, tracking identifier or payment reservation.
CREATE TABLE impression_uploads (
 id TEXT PRIMARY KEY NOT NULL,
 worker TEXT NOT NULL REFERENCES workers(id),
 client_key TEXT NOT NULL,
 bytes INTEGER NOT NULL CHECK(bytes BETWEEN 32 AND 536870912),
 state TEXT NOT NULL CHECK(state IN ('open','finishing','discard')),
 expires INTEGER NOT NULL,
 lease TEXT,
 lease_until INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX impression_upload_active_worker ON impression_uploads(worker) WHERE state!='discard';
CREATE INDEX impression_upload_expiry ON impression_uploads(state,expires);
