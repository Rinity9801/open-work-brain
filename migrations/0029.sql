CREATE TABLE map_reviewer_login(worker TEXT PRIMARY KEY REFERENCES workers(id),nonce TEXT, deadline INTEGER NOT NULL, pubkey TEXT, until_ms INTEGER NOT NULL DEFAULT 0);
