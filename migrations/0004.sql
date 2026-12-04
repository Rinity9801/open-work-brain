ALTER TABLE workers ADD COLUMN recovery_hash TEXT;
CREATE UNIQUE INDEX workers_recovery ON workers(recovery_hash) WHERE recovery_hash IS NOT NULL;
