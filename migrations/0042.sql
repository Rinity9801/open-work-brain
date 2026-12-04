-- One counter per signed-in organizer, reset on the first request of a new UTC day.
-- Contains no prompt text, campaign details or model replies.
CREATE TABLE planner_ai_usage (
  organizer TEXT PRIMARY KEY,
  utc_day INTEGER NOT NULL,
  attempts INTEGER NOT NULL CHECK (attempts BETWEEN 1 AND 12)
);
