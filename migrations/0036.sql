-- Short-lived diagnostic counts for the private testimonial flow. No worker,
-- media key, filename, device, network address, or caller-provided timestamp.
CREATE TABLE impression_events (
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
  (event='validation_failed' AND server=0 AND reason IN ('empty_file','too_large','unsupported_format')) OR
  (event='upload_failed' AND (
   (server=0 AND reason IN ('session','network','timeout','aborted','invalid_response','rejected')) OR
   (server=1 AND reason IN ('session','reviewer','availability','no_spot','file_size','incomplete','unsupported_format','storage','save'))
  ))
 )
) WITHOUT ROWID;
CREATE INDEX impression_events_recent ON impression_events(at);
CREATE INDEX impression_events_rate ON impression_events(server,at);
