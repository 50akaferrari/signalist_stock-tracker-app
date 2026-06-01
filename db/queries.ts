/**
 * db/queries.ts — single source of SQL truth.
 *
 * Pure SQL + types. No business logic. All callers are responsible for
 * orchestration; this file just maps DB rows to typed values.
 */

import { neon } from '@neondatabase/serverless';
import { aggregateTickerScore } from '@/lib/scoring';
import type { NewsScore, ScoredItem, TickerWithWeight } from '@/lib/scoring';

const rawSql = neon(process.env.DATABASE_URL!);

function isTransientError(err: unknown): boolean {
  const msg = String(err);
  return (
    msg.includes('fetch failed') ||
    msg.includes('ECONNRESET') ||
    msg.includes('ETIMEDOUT') ||
    msg.includes('UND_ERR_SOCKET') ||
    msg.includes('ConnectTimeoutError')
  );
}

async function withRetry<T>(fn: () => Promise<T>, attempts = 3, baseMs = 200): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (!isTransientError(err) || i === attempts - 1) throw err;
      const delay = baseMs * Math.pow(2, i);
      console.warn(
        `[db] transient error, retry ${i + 1}/${attempts - 1} in ${delay}ms:`,
        String(err).slice(0, 100)
      );
      await new Promise((r) => setTimeout(r, delay));
    }
  }
  throw lastErr;
}

export const sql = ((strings: TemplateStringsArray, ...values: unknown[]) =>
  withRetry(() => rawSql(strings, ...values))) as typeof rawSql;

export type Theme = { id: string; name: string; slug: string };

// ─────────────────────────────────────────────────────────────────────
// Tickers
// ─────────────────────────────────────────────────────────────────────

export async function getAllTickers(): Promise<string[]> {
  const rows = await sql`SELECT DISTINCT ticker FROM theme_tickers ORDER BY ticker`;
  return rows.map((r) => r.ticker as string);
}

// ─────────────────────────────────────────────────────────────────────
// scored_news
// ─────────────────────────────────────────────────────────────────────

export async function articleExists(article_hash: string): Promise<boolean> {
  const rows = await sql`SELECT 1 FROM scored_news WHERE article_hash = ${article_hash} LIMIT 1`;
  return rows.length > 0;
}

export async function insertScoredNews(args: {
  article_hash: string;
  headline: string;
  source: string;
  source_url: string;
  published_at: string;
  body_excerpt: string;
  tickers: string[];
  score: NewsScore;
  llm_model: string;
  llm_cost_cents: number;
}): Promise<void> {
  const s = args.score;
  await sql`
    INSERT INTO scored_news (
      article_hash, headline, source, source_url, published_at, body_excerpt, tickers,
      sentiment, score, severity, impact, confidence, time_horizon,
      ticker_relevance, key_themes, reasoning, llm_model, llm_cost_cents
    ) VALUES (
      ${args.article_hash}, ${args.headline}, ${args.source}, ${args.source_url},
      ${args.published_at}, ${args.body_excerpt}, ${args.tickers},
      ${s.sentiment}, ${s.score}, ${s.severity}, ${s.impact}, ${s.confidence}, ${s.time_horizon},
      ${JSON.stringify(s.ticker_relevance)}::jsonb, ${s.key_themes}, ${s.reasoning},
      ${args.llm_model}, ${args.llm_cost_cents}
    )
    ON CONFLICT (article_hash) DO NOTHING
  `;
}

export async function getRecentNewsForTicker(ticker: string): Promise<ScoredItem[]> {
  const rows = await sql`
    SELECT published_at, sentiment, score, severity, impact, confidence,
           time_horizon, ticker_relevance, key_themes, reasoning
    FROM scored_news
    WHERE ${ticker} = ANY(tickers)
      AND published_at > NOW() - INTERVAL '72 hours'
      AND confidence >= 0.3
  `;
  return rows.map((r) => ({
    publishedAt: new Date(r.published_at as string | number | Date),
    score: {
      sentiment: r.sentiment as NewsScore['sentiment'],
      score: r.score as number,
      severity: r.severity as number,
      impact: r.impact as number,
      confidence: Number(r.confidence),
      time_horizon: r.time_horizon as NewsScore['time_horizon'],
      ticker_relevance: r.ticker_relevance as Record<string, number>,
      key_themes: r.key_themes as string[],
      reasoning: r.reasoning as string,
    },
  }));
}

/**
 * Same as getRecentNewsForTicker but includes the article UUID so the
 * aggregator can produce theme_scores.top_news_ids. Structurally a
 * superset of ScoredItem (extra `id`), so it can also be passed to
 * aggregateTickerScore() without conversion.
 */
export interface ScoredNewsWithId extends ScoredItem {
  id: string;
}

export async function getRecentScoredNewsForTicker(ticker: string): Promise<ScoredNewsWithId[]> {
  const rows = await sql`
    SELECT id, published_at, sentiment, score, severity, impact, confidence,
           time_horizon, ticker_relevance, key_themes, reasoning
    FROM scored_news
    WHERE ${ticker} = ANY(tickers)
      AND published_at > NOW() - INTERVAL '72 hours'
      AND confidence >= 0.3
  `;
  return rows.map((r) => ({
    id: r.id as string,
    publishedAt: new Date(r.published_at as string | number | Date),
    score: {
      sentiment: r.sentiment as NewsScore['sentiment'],
      score: r.score as number,
      severity: r.severity as number,
      impact: r.impact as number,
      confidence: Number(r.confidence),
      time_horizon: r.time_horizon as NewsScore['time_horizon'],
      ticker_relevance: r.ticker_relevance as Record<string, number>,
      key_themes: r.key_themes as string[],
      reasoning: r.reasoning as string,
    },
  }));
}

// ─────────────────────────────────────────────────────────────────────
// themes
// ─────────────────────────────────────────────────────────────────────

export async function listThemes(): Promise<Theme[]> {
  const rows = await sql`SELECT id, name, slug FROM themes ORDER BY name`;
  return rows.map((r) => ({ id: r.id as string, name: r.name as string, slug: r.slug as string }));
}

export async function getThemeMembership(themeId: string): Promise<TickerWithWeight[]> {
  const rows = await sql`SELECT ticker, weight FROM theme_tickers WHERE theme_id = ${themeId}`;
  return rows.map((r) => ({ ticker: r.ticker as string, weight: Number(r.weight) }));
}

// ─────────────────────────────────────────────────────────────────────
// theme_scores
// ─────────────────────────────────────────────────────────────────────

export async function upsertThemeScore(args: {
  theme_id: string;
  score: number | null;
  coverage: number;
  top_news_ids: string[];
}): Promise<void> {
  await sql`
    INSERT INTO theme_scores (theme_id, score, coverage, top_news_ids, computed_at)
    VALUES (${args.theme_id}, ${args.score}, ${args.coverage}, ${args.top_news_ids}, NOW())
    ON CONFLICT (theme_id) DO UPDATE SET
      score = EXCLUDED.score,
      coverage = EXCLUDED.coverage,
      top_news_ids = EXCLUDED.top_news_ids,
      computed_at = EXCLUDED.computed_at
  `;
}

// ─────────────────────────────────────────────────────────────────────
// Home dashboard queries
// ─────────────────────────────────────────────────────────────────────

export interface ThemeWithScore {
  id: string;
  name: string;
  slug: string;
  score: number | null;
  coverage: number;
  tickerCount: number;
  top_news_ids: string[];
  computed_at: Date | null;
}

export async function listThemesWithScores(): Promise<ThemeWithScore[]> {
  const rows = await sql`
    SELECT
      t.id, t.name, t.slug,
      ts.score, ts.coverage, ts.top_news_ids, ts.computed_at,
      (SELECT COUNT(*) FROM theme_tickers tt WHERE tt.theme_id = t.id) AS ticker_count
    FROM themes t
    LEFT JOIN theme_scores ts ON ts.theme_id = t.id
    ORDER BY ts.score DESC NULLS LAST
  `;
  return rows.map((r) => ({
    id: r.id as string,
    name: r.name as string,
    slug: r.slug as string,
    score: r.score === null || r.score === undefined ? null : Number(r.score),
    coverage: r.coverage === null || r.coverage === undefined ? 0 : Number(r.coverage),
    tickerCount: Number(r.ticker_count),
    top_news_ids: (r.top_news_ids as string[] | null) ?? [],
    computed_at: r.computed_at ? new Date(r.computed_at as string | number | Date) : null,
  }));
}

export interface NewsPreview {
  id: string;
  headline: string;
  sentiment: 'bullish' | 'bearish' | 'neutral';
  score: number;
  source: string;
  source_url: string;
  published_at: Date;
}

export interface ThemeDetail {
  theme: {
    id: string;
    name: string;
    slug: string;
    description: string | null;
  };
  score: number | null;
  coverage: number;
  computedAt: Date | null;
  totalScoredLast72h: number;
  tickers: Array<{
    ticker: string;
    score: number | null;
    newsCount: number;
  }>;
  topNews: Array<{
    id: string;
    headline: string;
    sentiment: 'bullish' | 'bearish' | 'neutral';
    score: number;
    severity: number;
    impact: number;
    confidence: number;
    source: string;
    source_url: string;
    published_at: Date;
    reasoning: string;
    key_themes: string[];
  }>;
}

export async function getThemeFullDetail(slug: string): Promise<ThemeDetail | null> {
  const themeRows = await sql`
    SELECT t.id, t.name, t.slug, t.description,
           ts.score, ts.coverage, ts.computed_at, ts.top_news_ids
    FROM themes t
    LEFT JOIN theme_scores ts ON ts.theme_id = t.id
    WHERE t.slug = ${slug}
    LIMIT 1
  `;
  if (themeRows.length === 0) return null;
  const t = themeRows[0];

  const memberships = await sql`
    SELECT ticker, weight FROM theme_tickers WHERE theme_id = ${t.id as string}
  `;

  const tickerResults = await Promise.all(
    memberships.map(async (m) => {
      const items = await getRecentScoredNewsForTicker(m.ticker as string);
      const { score, newsCount } = aggregateTickerScore(m.ticker as string, items);
      return { ticker: m.ticker as string, score, newsCount };
    })
  );

  const topNewsIds: string[] = (t.top_news_ids as string[] | null) ?? [];
  const topNewsRows = topNewsIds.length === 0
    ? []
    : await sql`
        SELECT id, headline, sentiment, score, severity, impact, confidence,
               source, source_url, published_at, reasoning, key_themes,
               array_position(${topNewsIds}::uuid[], id) AS rank
        FROM scored_news
        WHERE id = ANY(${topNewsIds}::uuid[])
        ORDER BY rank
      `;

  const tickerList = memberships.map((m) => m.ticker as string);
  const totalRows = tickerList.length === 0
    ? [{ n: 0 }]
    : await sql`
        SELECT COUNT(DISTINCT id)::int AS n
        FROM scored_news
        WHERE tickers && ${tickerList}::text[]
          AND published_at > NOW() - INTERVAL '72 hours'
          AND confidence >= 0.3
      `;

  return {
    theme: {
      id: t.id as string,
      name: t.name as string,
      slug: t.slug as string,
      description: (t.description as string | null) ?? null,
    },
    score: t.score === null || t.score === undefined ? null : Number(t.score),
    coverage: t.coverage === null || t.coverage === undefined ? 0 : Number(t.coverage),
    computedAt: t.computed_at ? new Date(t.computed_at as string | number | Date) : null,
    totalScoredLast72h: Number(totalRows[0].n),
    tickers: tickerResults,
    topNews: topNewsRows.map((r) => ({
      id: r.id as string,
      headline: r.headline as string,
      sentiment: r.sentiment as 'bullish' | 'bearish' | 'neutral',
      score: Number(r.score),
      severity: Number(r.severity),
      impact: Number(r.impact),
      confidence: Number(r.confidence),
      source: r.source as string,
      source_url: r.source_url as string,
      published_at: new Date(r.published_at as string | number | Date),
      reasoning: r.reasoning as string,
      key_themes: (r.key_themes as string[] | null) ?? [],
    })),
  };
}

export async function getTopNewsForTheme(themeId: string, limit: number): Promise<NewsPreview[]> {
  const rows = await sql`
    SELECT
      s.id, s.headline, s.sentiment, s.score, s.source, s.source_url, s.published_at,
      array_position(ts.top_news_ids, s.id) AS rank
    FROM theme_scores ts
    JOIN scored_news s ON s.id = ANY(ts.top_news_ids[1:${limit}])
    WHERE ts.theme_id = ${themeId}
    ORDER BY rank
  `;
  return rows.map((r) => ({
    id: r.id as string,
    headline: r.headline as string,
    sentiment: r.sentiment as NewsPreview['sentiment'],
    score: Number(r.score),
    source: r.source as string,
    source_url: r.source_url as string,
    published_at: new Date(r.published_at as string | number | Date),
  }));
}

// ─────────────────────────────────────────────────────────────────────
// llm_cost_log
// ─────────────────────────────────────────────────────────────────────

export async function todaysCost(): Promise<{ scoring_cents: number; briefs_cents: number }> {
  const rows = await sql`
    SELECT scoring_cents, briefs_cents FROM llm_cost_log WHERE day = CURRENT_DATE
  `;
  if (rows.length === 0) return { scoring_cents: 0, briefs_cents: 0 };
  return {
    scoring_cents: Number(rows[0].scoring_cents),
    briefs_cents: Number(rows[0].briefs_cents),
  };
}

export async function bumpScoringCost(cents: number): Promise<void> {
  await sql`
    INSERT INTO llm_cost_log (day, scoring_cents, call_count, updated_at)
    VALUES (CURRENT_DATE, ${cents}, 1, NOW())
    ON CONFLICT (day) DO UPDATE SET
      scoring_cents = llm_cost_log.scoring_cents + ${cents},
      call_count    = llm_cost_log.call_count + 1,
      updated_at    = NOW()
  `;
}

export async function bumpBriefCost(cents: number): Promise<void> {
  await sql`
    INSERT INTO llm_cost_log (day, briefs_cents, call_count)
    VALUES (CURRENT_DATE, ${cents}, 1)
    ON CONFLICT (day) DO UPDATE
      SET briefs_cents = llm_cost_log.briefs_cents + EXCLUDED.briefs_cents,
          call_count = llm_cost_log.call_count + 1,
          updated_at = NOW()
  `;
}

// ─────────────────────────────────────────────────────────────────────
// Settings page — theme + ticker CRUD
// ─────────────────────────────────────────────────────────────────────

export interface ThemeWithTickers {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  tickers: string[];
}

export async function listThemesWithTickers(): Promise<ThemeWithTickers[]> {
  const rows = await sql`
    SELECT
      t.id, t.name, t.slug, t.description,
      COALESCE(
        ARRAY_AGG(tt.ticker ORDER BY tt.added_at) FILTER (WHERE tt.ticker IS NOT NULL),
        ARRAY[]::text[]
      ) AS tickers
    FROM themes t
    LEFT JOIN theme_tickers tt ON tt.theme_id = t.id
    GROUP BY t.id, t.name, t.slug, t.description
    ORDER BY t.name
  `;
  return rows.map((r) => ({
    id: r.id as string,
    name: r.name as string,
    slug: r.slug as string,
    description: (r.description as string | null) ?? null,
    tickers: (r.tickers as string[] | null) ?? [],
  }));
}

export async function createTheme(args: {
  name: string;
  slug: string;
  description: string | null;
}): Promise<string | null> {
  const rows = await sql`
    INSERT INTO themes (name, slug, description)
    VALUES (${args.name}, ${args.slug}, ${args.description})
    ON CONFLICT (slug) DO NOTHING
    RETURNING id
  `;
  return rows.length > 0 ? (rows[0].id as string) : null;
}

export async function deleteTheme(id: string): Promise<void> {
  // ON DELETE CASCADE handles theme_tickers, theme_scores, alert_rules
  await sql`DELETE FROM themes WHERE id = ${id}`;
}

export async function updateTheme(
  id: string,
  patch: { name?: string; description?: string | null }
): Promise<void> {
  if (patch.name !== undefined && patch.description !== undefined) {
    await sql`UPDATE themes SET name = ${patch.name}, description = ${patch.description}, updated_at = NOW() WHERE id = ${id}`;
  } else if (patch.name !== undefined) {
    await sql`UPDATE themes SET name = ${patch.name}, updated_at = NOW() WHERE id = ${id}`;
  } else if (patch.description !== undefined) {
    await sql`UPDATE themes SET description = ${patch.description}, updated_at = NOW() WHERE id = ${id}`;
  }
}

export async function addTickerToTheme(
  themeId: string,
  ticker: string,
  weight: number = 1.0
): Promise<void> {
  await sql`
    INSERT INTO theme_tickers (theme_id, ticker, weight)
    VALUES (${themeId}, ${ticker}, ${weight})
    ON CONFLICT (theme_id, ticker) DO NOTHING
  `;
}

export async function removeTickerFromTheme(themeId: string, ticker: string): Promise<void> {
  await sql`DELETE FROM theme_tickers WHERE theme_id = ${themeId} AND ticker = ${ticker}`;
}
