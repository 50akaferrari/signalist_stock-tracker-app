-- ─────────────────────────────────────────────────────────────────────
-- News Dashboard — Postgres schema migration v1
-- Target: Vercel Postgres (Neon free tier)
-- Apply once after provisioning. Idempotent (uses IF NOT EXISTS).
-- ─────────────────────────────────────────────────────────────────────

-- Extensions
CREATE EXTENSION IF NOT EXISTS pgcrypto;  -- for gen_random_uuid()

-- ─────────────────────────────────────────────────────────────────────
-- themes
-- A user-defined index (e.g., "AI", "Space", "Crypto Majors")
-- ─────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS themes (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT NOT NULL,
  slug        TEXT NOT NULL UNIQUE,
  description TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_themes_slug ON themes(slug);

-- ─────────────────────────────────────────────────────────────────────
-- theme_tickers
-- Many-to-many: a theme has many tickers, each with an optional weight
-- ─────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS theme_tickers (
  theme_id  UUID NOT NULL REFERENCES themes(id) ON DELETE CASCADE,
  ticker    TEXT NOT NULL,
  weight    REAL NOT NULL DEFAULT 1.0 CHECK (weight > 0),
  added_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (theme_id, ticker)
);

CREATE INDEX IF NOT EXISTS idx_theme_tickers_ticker ON theme_tickers(ticker);

-- ─────────────────────────────────────────────────────────────────────
-- scored_news
-- One row per scored news article. See docs/02_output_schema.md for
-- the LLM output shape.
-- ─────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS scored_news (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  article_hash      TEXT NOT NULL UNIQUE,                -- sha256(headline + source + date)
  headline          TEXT NOT NULL,
  source            TEXT NOT NULL,
  source_url        TEXT NOT NULL,
  published_at      TIMESTAMPTZ NOT NULL,
  scored_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  body_excerpt      TEXT NOT NULL,
  tickers           TEXT[] NOT NULL,

  -- LLM output (validated by Zod before insert)
  sentiment         TEXT NOT NULL CHECK (sentiment IN ('bullish','bearish','neutral')),
  score             SMALLINT NOT NULL CHECK (score BETWEEN -100 AND 100),
  severity          SMALLINT NOT NULL CHECK (severity BETWEEN 1 AND 10),
  impact            SMALLINT NOT NULL CHECK (impact BETWEEN 1 AND 10),
  confidence        REAL NOT NULL CHECK (confidence BETWEEN 0 AND 1),
  time_horizon      TEXT NOT NULL CHECK (time_horizon IN ('short','medium','long')),
  ticker_relevance  JSONB NOT NULL,
  key_themes        TEXT[] NOT NULL,
  reasoning         TEXT NOT NULL,

  -- ops / cost tracking
  llm_model         TEXT NOT NULL,
  llm_cost_cents    REAL NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_scored_news_published    ON scored_news(published_at DESC);
CREATE INDEX IF NOT EXISTS idx_scored_news_tickers      ON scored_news USING GIN(tickers);
CREATE INDEX IF NOT EXISTS idx_scored_news_themes       ON scored_news USING GIN(key_themes);
CREATE INDEX IF NOT EXISTS idx_scored_news_confidence   ON scored_news(confidence)
  WHERE confidence >= 0.3;

-- ─────────────────────────────────────────────────────────────────────
-- theme_scores
-- Materialized rollup: per-theme bull/bear score, recomputed by the
-- aggregator Inngest function.
-- ─────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS theme_scores (
  theme_id      UUID PRIMARY KEY REFERENCES themes(id) ON DELETE CASCADE,
  score         SMALLINT,                              -- NULL when no recent news
  coverage      REAL NOT NULL DEFAULT 0,               -- 0..1 share of tickers with news
  top_news_ids  UUID[] NOT NULL DEFAULT '{}',
  summary_text  TEXT,                                  -- daily-brief output, when present
  computed_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_theme_scores_computed ON theme_scores(computed_at DESC);

-- ─────────────────────────────────────────────────────────────────────
-- alert_rules
-- User-configured triggers: e.g., "AI index score drops below -30"
-- ─────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS alert_rules (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  theme_id        UUID REFERENCES themes(id) ON DELETE CASCADE,  -- nullable: cross-theme rules allowed later
  name            TEXT NOT NULL,
  condition       JSONB NOT NULL,                                -- e.g. {"type":"score_below","value":-30}
  channel         TEXT NOT NULL CHECK (channel IN ('telegram','email','both')),
  enabled         BOOLEAN NOT NULL DEFAULT TRUE,
  last_fired_at   TIMESTAMPTZ,
  cooldown_min    INTEGER NOT NULL DEFAULT 60,                   -- min minutes between fires
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_alert_rules_theme   ON alert_rules(theme_id);
CREATE INDEX IF NOT EXISTS idx_alert_rules_enabled ON alert_rules(enabled) WHERE enabled = TRUE;

-- ─────────────────────────────────────────────────────────────────────
-- llm_cost_log
-- Daily cost tracking so we can enforce the $30/mo budget cap
-- ─────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS llm_cost_log (
  day           DATE PRIMARY KEY,
  scoring_cents REAL NOT NULL DEFAULT 0,
  briefs_cents  REAL NOT NULL DEFAULT 0,
  call_count    INTEGER NOT NULL DEFAULT 0,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ─────────────────────────────────────────────────────────────────────
-- Maintenance: drop news older than 30 days to stay on Postgres free tier
-- Run from a low-frequency cron or weekly.
-- (Not auto-scheduled — call manually from an Inngest function later.)
-- ─────────────────────────────────────────────────────────────────────
-- DELETE FROM scored_news WHERE published_at < NOW() - INTERVAL '30 days';

-- ─────────────────────────────────────────────────────────────────────
-- Sanity: confirm all tables created
-- ─────────────────────────────────────────────────────────────────────
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN ('themes','theme_tickers','scored_news','theme_scores','alert_rules','llm_cost_log')
ORDER BY table_name;
