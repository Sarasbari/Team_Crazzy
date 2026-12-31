-- Task 1 (Search): portable pg_trgm (verified in PGlite 1.6 & Supabase Postgres) + simple FTS.
-- 'simple' dictionary preserves Devanagari (Marathi/Hindi) and English tokens safely.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS idx_grievances_text_trgm
  ON grievances USING gin (complaint_text gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_grievances_fts_simple
  ON grievances USING gin (to_tsvector('simple', COALESCE(summary_en, '') || ' ' || complaint_text));
