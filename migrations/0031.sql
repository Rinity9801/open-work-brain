ALTER TABLE caracas_captures ADD COLUMN approval_source TEXT
  CHECK(approval_source IN ('automatic','reviewer'));
