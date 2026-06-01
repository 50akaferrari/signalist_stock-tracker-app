-- Audit patch: add hot-path indexes
-- Idempotent — safe to re-run.

CREATE INDEX IF NOT EXISTS idx_scored_news_scored_at ON scored_news(scored_at DESC);
CREATE INDEX IF NOT EXISTS idx_alert_history_fired ON alert_history(last_fired_at DESC);
