-- A scan is read-only. All entry points reserve seats through caracas_members.
CREATE TRIGGER caracas_member_cap BEFORE INSERT ON caracas_members
WHEN NOT EXISTS(SELECT 1 FROM caracas_members WHERE worker=NEW.worker)
 AND (SELECT count(*) FROM caracas_members)>=50
BEGIN SELECT RAISE(IGNORE); END;
-- Each of the 50 seats can claim one paid placement. A rejected photo can be retaken.
CREATE UNIQUE INDEX caracas_one_active_placement_per_member ON caracas_captures(worker) WHERE state!='rejected';
