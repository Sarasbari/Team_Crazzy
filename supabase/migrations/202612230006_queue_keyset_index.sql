-- Task 2 follow-up: the global officer queue orders by data_origin ASC
-- ("LIVE" sorts before "SYNTHETIC_DEMO"), then created_at/submission_date/
-- grievance_id DESC. Replace the earlier expression index that sorted
-- (data_origin = 'LIVE') DESC and therefore could not serve the query order.

DROP INDEX IF EXISTS idx_grievances_keyset_live;

CREATE INDEX IF NOT EXISTS idx_grievances_keyset_order
  ON grievances (data_origin ASC, created_at DESC, submission_date DESC, grievance_id DESC);
