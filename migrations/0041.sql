-- Production campaigns and their market drafts share a planner-only worker id
-- derived from the authenticated Nostr key. No browser token is issued for it.
-- These limits apply even when requests race across devices or campaigns.
CREATE INDEX planner_assets_campaign ON planner_assets(campaign);
CREATE TABLE planner_campaign_days(
 owner TEXT PRIMARY KEY REFERENCES workers(id),day INTEGER NOT NULL,created INTEGER NOT NULL
);
CREATE TRIGGER planner_campaign_capacity AFTER INSERT ON planner_campaigns BEGIN
 INSERT INTO planner_campaign_days(owner,day,created) VALUES(NEW.owner,unixepoch()/86400,1)
 ON CONFLICT(owner) DO UPDATE SET day=excluded.day,
 created= CASE WHEN day=excluded.day THEN created+1 ELSE 1 END;
 SELECT CASE WHEN (SELECT created FROM planner_campaign_days WHERE owner=NEW.owner)>24
 THEN RAISE(ABORT,'planner_campaign_limit') END;
END;
CREATE TRIGGER planner_material_capacity BEFORE INSERT ON planner_assets
WHEN length(NEW.bytes) + coalesce((
 SELECT sum(length(a.bytes)) FROM planner_campaigns c JOIN planner_assets a ON a.campaign=c.id
 WHERE c.owner=(SELECT owner FROM planner_campaigns WHERE id=NEW.campaign)
),0)>16777216
BEGIN SELECT RAISE(ABORT,'planner_material_limit'); END;
