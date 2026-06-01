-- Migration: alert_history table for tracking alert cooldowns + score deltas
-- Idempotent — safe to re-run.

CREATE TABLE IF NOT EXISTS alert_history (
  rule_key       TEXT PRIMARY KEY,           -- e.g., 'score-swing:<uuid>' or 'major-news:<uuid>'
  last_score     SMALLINT,                   -- for score-swing rules: the score we last fired at
  last_fired_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_alert_history_fired ON alert_history(last_fired_at DESC);

-- Sanity check
SELECT 'alert_history' AS table_name,
       COUNT(*) AS row_count
FROM alert_history;
