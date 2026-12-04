-- Campaign goal and prepaid capacity are independent. Preserve all credits and the original invoice.
ALTER TABLE caracas_job ADD COLUMN poster_goal INTEGER NOT NULL DEFAULT 150 CHECK(poster_goal > 0);
