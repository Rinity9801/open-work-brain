-- Extend the reason allowlist while retaining the complete existing diagnostic window.
CREATE TABLE impression_events_next (
 attempt TEXT NOT NULL CHECK(length(attempt)=36),
 event TEXT NOT NULL,
 reason TEXT NOT NULL DEFAULT '',
 server INTEGER NOT NULL CHECK(server IN (0,1)),
 at INTEGER NOT NULL,
 PRIMARY KEY(attempt,event),
 CHECK(
  (event IN ('record_tapped','choose_tapped','picker_cancelled','video_selected') AND server=0 AND reason='') OR
  (event='upload_started' AND reason='') OR
  (event='received' AND server=1 AND reason='') OR
  (event='validation_failed' AND server=0 AND reason IN ('empty_file','too_large','unsupported_format','picker_error','picker_denied','form_unavailable','unknown')) OR
  (event='upload_failed' AND (
   (server=0 AND reason IN ('session','network','timeout','aborted','invalid_response','rejected','file_read','expired','edge_limit','no_spot','unknown','unsupported_format','capacity','offline','rate_limited','picker_error','file_size')) OR
   (server=1 AND reason IN ('session','reviewer','availability','no_spot','file_size','incomplete','unsupported_format','storage','save','expired','capacity','part_size','unknown','network','timeout'))
  ))
 )
) WITHOUT ROWID;
INSERT INTO impression_events_next SELECT * FROM impression_events;
DROP TABLE impression_events;
ALTER TABLE impression_events_next RENAME TO impression_events;
CREATE INDEX impression_events_recent ON impression_events(at);
CREATE INDEX impression_events_rate ON impression_events(server,at);
-- Keep separate reasons seen during a retry without linking a worker to media.
CREATE TABLE impression_problems (
 attempt TEXT NOT NULL,event TEXT NOT NULL,reason TEXT NOT NULL,server INTEGER NOT NULL,at INTEGER NOT NULL,
 PRIMARY KEY(attempt,event,reason,server)
) WITHOUT ROWID;
CREATE INDEX impression_problems_recent ON impression_problems(at);
INSERT INTO impression_problems SELECT attempt,event,reason,server,at FROM impression_events WHERE reason!='';
CREATE TRIGGER impression_problems_insert AFTER INSERT ON impression_events WHEN NEW.reason!='' BEGIN
 INSERT INTO impression_problems VALUES(NEW.attempt,NEW.event,NEW.reason,NEW.server,NEW.at)
 ON CONFLICT(attempt,event,reason,server) DO UPDATE SET at=MAX(at,excluded.at);
END;
CREATE TRIGGER impression_problems_update AFTER UPDATE ON impression_events WHEN NEW.reason!='' BEGIN
 INSERT INTO impression_problems VALUES(NEW.attempt,NEW.event,NEW.reason,NEW.server,NEW.at)
 ON CONFLICT(attempt,event,reason,server) DO UPDATE SET at=MAX(at,excluded.at);
END;
