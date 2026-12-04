-- Private guide planner. All courses of paid work continue through market_tasks.
CREATE TABLE planner_members(owner TEXT PRIMARY KEY REFERENCES workers(id));
CREATE TABLE planner_guide_versions(guide_id TEXT PRIMARY KEY,metadata TEXT NOT NULL CHECK(json_valid(metadata)));
CREATE TABLE planner_guide_pages(guide_id TEXT NOT NULL,page INTEGER NOT NULL CHECK(page>0),printed TEXT,body TEXT NOT NULL,PRIMARY KEY(guide_id,page));
CREATE TABLE planner_campaigns(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES workers(id),rev INTEGER NOT NULL CHECK(rev>=1),plan TEXT NOT NULL CHECK(json_valid(plan)),provider TEXT NOT NULL,updated_at INTEGER NOT NULL,operation TEXT NOT NULL);
CREATE INDEX planner_owner_updated ON planner_campaigns(owner,updated_at DESC);
CREATE TABLE planner_proposals(token TEXT PRIMARY KEY,campaign TEXT NOT NULL REFERENCES planner_campaigns(id),rev INTEGER NOT NULL,plan TEXT NOT NULL CHECK(json_valid(plan)),provider TEXT NOT NULL,expires INTEGER NOT NULL);
CREATE INDEX planner_prop_campaign ON planner_proposals(campaign,rev);
CREATE TABLE planner_assets(id TEXT PRIMARY KEY,campaign TEXT NOT NULL REFERENCES planner_campaigns(id),mime TEXT NOT NULL,bytes BLOB NOT NULL);
CREATE TABLE planner_handoffs(campaign TEXT NOT NULL REFERENCES planner_campaigns(id),task_id TEXT NOT NULL,created_rev INTEGER NOT NULL,unit_index INTEGER NOT NULL,market_id TEXT PRIMARY KEY REFERENCES market_tasks(id),shared_ids TEXT NOT NULL CHECK(json_valid(shared_ids)),settled INTEGER NOT NULL DEFAULT 0,UNIQUE(campaign,task_id,created_rev,unit_index));
CREATE INDEX planner_handoffs_campaign ON planner_handoffs(campaign);
