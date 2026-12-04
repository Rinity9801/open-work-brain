-- Existing handles keep their visibility. Nicknames require a separate, explicit choice.
ALTER TABLE worker_profiles ADD COLUMN show_nickname INTEGER NOT NULL DEFAULT 0
 CHECK(show_nickname IN (0,1) AND (show_nickname=0 OR show_name=0));
