-- Migration: daily_briefs table for AI-generated homepage briefings
-- Idempotent — safe to re-run.

CREATE TABLE IF NOT EXISTS daily_briefs (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brief_date      DATE NOT NULL,
  brief_text      TEXT NOT NULL,
  generated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  model_used      TEXT NOT NULL,
  -- Snapshot of inputs for debugging / regression analysis
  themes_snapshot JSONB,
  news_snapshot   JSONB
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_daily_briefs_date ON daily_briefs(brief_date);
CREATE INDEX IF NOT EXISTS idx_daily_briefs_generated ON daily_briefs(generated_at DESC);

-- Sanity check
SELECT 'daily_briefs' AS table_name,
       COUNT(*) AS row_count
FROM daily_briefs;
