DROP INDEX caracas_one_active_placement_per_member;
CREATE INDEX caracas_count_placements_by_member ON caracas_captures(worker) WHERE state!='rejected';
CREATE TRIGGER caracas_five_per_member BEFORE INSERT ON caracas_captures
WHEN NEW.state!='rejected' AND (SELECT count(*) FROM caracas_captures WHERE worker=NEW.worker AND state!='rejected')>=5
BEGIN SELECT RAISE(IGNORE); END;
