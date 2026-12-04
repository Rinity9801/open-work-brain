-- 0027: League and You (the game layer, from the Open Work plan's game engine).
-- A worker may choose a public handle. It stays hidden unless show_name=1; until then the
-- league shows the worker's tier ("An Archivist"). Handles are unique without regard to case.
CREATE TABLE worker_profiles(
 worker TEXT PRIMARY KEY NOT NULL REFERENCES workers(id),
 handle TEXT COLLATE NOCASE UNIQUE CHECK(handle IS NULL OR (length(handle) BETWEEN 3 AND 20 AND handle NOT GLOB '*[^A-Za-z0-9_]*')),
 show_name INTEGER NOT NULL DEFAULT 0 CHECK(show_name IN (0,1)),
 updated INTEGER NOT NULL,
 CHECK(show_name=0 OR handle IS NOT NULL)
);

-- Every piece of accepted work, as XP. Read-only: XP cannot be written, only earned.
-- poster is who paid for the work (NULL for OpenWork's own missions). A task-board job earns at
-- most one XP per sat of its reward. The league (src/league.js) caps XP per poster per week and
-- from all posters together per week. Work on your own post never counts.
-- Campaign posters count from campaign_credit (Venezuela), demo_credit (the hackathon venue's
-- single reward) and room_credits (the hackathon room's 25 rewards).
-- week counts Mondays 00:00 UTC (1970-01-05 was a Monday); day counts UTC days.
CREATE VIEW xp_events AS
SELECT worker,source,poster,xp,pieces,at,(at-345600000)/604800000 AS week,at/86400000 AS day FROM (
 SELECT s.worker,s.mission AS source,NULL AS poster,
  CASE s.mission WHEN 'place' THEN 10 WHEN 'book' THEN 20 ELSE 30 END AS xp,1 AS pieces,
  coalesce(s.reviewed,s.stamp) AS at
 FROM submissions s WHERE s.state='accepted' AND s.mission IN ('place','book','nuance')
 UNION ALL
 SELECT a.worker,CASE WHEN t.poster IS NULL THEN 'task' ELSE 'poster' END,t.owner,
  min(CASE WHEN t.poster IS NULL THEN 20 ELSE 10*json_extract(t.poster,'$.count') END,t.reward),
  CASE WHEN t.poster IS NULL THEN 1 ELSE json_extract(t.poster,'$.count') END,
  coalesce(a.decided,a.submitted,a.created)
 FROM market_attempts a JOIN market_tasks t ON t.id=a.task
 WHERE a.state='accepted' AND a.worker!=t.owner
 UNION ALL
 SELECT c.worker,'campaign','campaign:'||coalesce(j.owner,'venezuela'),10,1,c.at
 FROM (SELECT worker,at FROM campaign_credit UNION ALL SELECT worker,at FROM demo_credit UNION ALL SELECT worker,at FROM room_credits) c LEFT JOIN caracas_job j ON j.id=1
 WHERE j.owner IS NULL OR c.worker!=j.owner
);
