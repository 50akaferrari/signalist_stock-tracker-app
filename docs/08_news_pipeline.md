# News Pipeline — Inngest functions spec

Three Inngest functions that turn Finnhub news into scored theme insights. Wired into Signalist's existing `lib/inngest/` setup.

```
                cron 0 * * * *
                       │
                       ▼
              ┌──────────────────┐
              │  poll-news       │
              │ (hourly)         │
              │ - fetch tickers  │
              │ - call Finnhub   │
              │ - article_hash   │
              │ - dedup → emit   │
              └────────┬─────────┘
                       │ news.article.found event (one per unique article)
                       │ throttled by Inngest
                       ▼
              ┌──────────────────┐
              │  score-news      │
              │ (event-driven)   │
              │ - call Claude    │
              │ - validate JSON  │
              │ - insert row     │
              └────────┬─────────┘
                       │ (writes scored_news; aggregator picks up next tick)
                       ▼
              ┌──────────────────┐
              │ aggregate-scores │
              │ (hourly :05)     │
              │ - rollup per     │
              │   theme          │
              │ - write          │
              │   theme_scores   │
              └──────────────────┘
```

---

## 1. `poll-news` — Finnhub fetcher + deduper

**File:** `lib/inngest/functions/poll-news.ts`

**Trigger:** cron `0 * * * *` (every hour at :00)

**Inputs:** none

**Behaviour:**

1. Query Postgres: `SELECT DISTINCT ticker FROM theme_tickers` → master ticker list
2. For each ticker (use `p-limit` with concurrency 5 to respect Finnhub's 60 req/min limit):
   - Call `getNews([ticker])` from `lib/actions/finnhub.actions.ts` (already returns max 6 articles)
3. For each article returned:
   - Compute `article_hash = sha256(lowercase(strip_punct(headline)) + "|" + source.toLowerCase() + "|" + datetime_iso_date)`
   - Check: `SELECT 1 FROM scored_news WHERE article_hash = $1`
   - If exists → skip
   - If new → fire Inngest event `news.article.found` with payload:
     ```ts
     {
       headline: string,
       source: string,
       url: string,
       published_at: string,    // ISO
       body: string,            // article.summary (Finnhub gives us ~200 chars)
       tickers: string[]        // all tickers from theme_tickers that matched this article (see below)
     }
     ```
4. **Multi-ticker matching:** before firing the event, check if the article body or `related` field mentions any OTHER tickers from `theme_tickers`. Pass all matched tickers in the event so scoring happens once with full context (article-level dedup).

**Concurrency / rate-limit safety:**

- Use `p-limit(5)` for Finnhub calls
- Wrap each call in try/catch; on 429 → wait 10s + retry once
- Log fails to `console.warn`, don't block the whole run

**Idempotency:** safe to run multiple times — dedup is via `article_hash` UNIQUE constraint.

**Expected volume:** ~75 tickers × ~6 articles = ~450 Finnhub returns/run. Dedup removes ~90% (most articles repeat across runs). Net new articles per run: ~10-50.

---

## 2. `score-news` — Claude scorer

**File:** `lib/inngest/functions/score-news.ts`

**Trigger:** event `news.article.found`

**Inputs:** event payload from `poll-news` (see above)

**Behaviour:**

1. Build `ArticleInput`:
   ```ts
   {
     headline,
     source,
     publishedAt: published_at,
     tickers,
     body: body.slice(0, 500)
   }
   ```
2. Call `scoreArticle(input)` from `lib/scoring`
3. Compute `article_hash` same way as poll-news (deterministic)
4. INSERT into `scored_news`. On `article_hash` UNIQUE conflict → DO NOTHING (race-safe)
5. Update `llm_cost_log` for today (UPSERT row, increment `scoring_cents`, `call_count`)
6. If `scoreArticle()` returned the failure fallback (`key_themes: ["scoring-failed"]`), log to `console.error` but still insert with confidence=0 so we have an audit trail

**Inngest throttle config:**

```ts
{
  throttle: {
    limit: 50,            // max 50 concurrent across the function
    period: "1m",
    key: "global"
  }
}
```

This prevents the score-news worker from saturating Claude's rate limit during big news bursts.

**Cost cap:**

Before scoring, check `llm_cost_log` for today. If `scoring_cents + briefs_cents > 100` ($1/day cap), skip with a warn log. **This is the budget circuit breaker.** $1/day × 30 days = $30 hard ceiling.

---

## 3. `aggregate-scores` — per-theme rollup

**File:** `lib/inngest/functions/aggregate-scores.ts`

**Trigger:** cron `5 * * * *` (every hour at :05, just after poll-news fires)

**Inputs:** none

**Behaviour:**

1. Query: `SELECT id, name FROM themes` → list of themes to compute
2. For each theme:
   a. `SELECT ticker, weight FROM theme_tickers WHERE theme_id = $1` → membership
   b. For each ticker, query relevant scored news:
      ```sql
      SELECT * FROM scored_news
      WHERE $1 = ANY(tickers)
        AND published_at > NOW() - INTERVAL '72 hours'
        AND confidence >= 0.3
      ```
   c. Pass to `aggregateTickerScore(ticker, items)` from `lib/scoring`
   d. Pass per-ticker results to `aggregateIndexScore(tickerScores, membership)` → final theme score
   e. Collect `top_news_ids` (the top 10 articles by `severity × impact × confidence` across the theme's tickers)
3. UPSERT into `theme_scores`:
   ```sql
   INSERT INTO theme_scores (theme_id, score, coverage, top_news_ids, computed_at)
   VALUES ($1, $2, $3, $4, NOW())
   ON CONFLICT (theme_id) DO UPDATE SET
     score = EXCLUDED.score,
     coverage = EXCLUDED.coverage,
     top_news_ids = EXCLUDED.top_news_ids,
     computed_at = EXCLUDED.computed_at;
   ```

**Performance:** all aggregation is pure math + a few queries. Should complete in <2s for ~10 themes. No LLM calls.

---

## Registration in `lib/inngest/functions.ts`

```ts
import { pollNews } from "./functions/poll-news";
import { scoreNews } from "./functions/score-news";
import { aggregateScores } from "./functions/aggregate-scores";

// Existing exports stay
export {
  sendSignUpEmail,
  sendDailyNewsSummary,
  // new
  pollNews,
  scoreNews,
  aggregateScores,
};
```

Then in `app/api/inngest/route.ts`, add them to the `serve({ functions: [...] })` array.

---

## Manual triggers (for testing without waiting for cron)

Inngest dashboard or `inngest dev` lets you fire functions on demand. Add manual triggers for dev convenience:

```ts
export const pollNews = inngest.createFunction(
  { id: "poll-news" },
  [
    { cron: "0 * * * *" },
    { event: "manual/poll-news" },
  ],
  async ({ step }) => { /* ... */ }
);
```

This way you can fire `manual/poll-news` from the Inngest dev UI to test without waiting an hour.

---

## DB queries we'll need

```ts
// db/queries.ts — single source of SQL truth

import { neon } from "@neondatabase/serverless";
const sql = neon(process.env.DATABASE_URL!);

export async function getAllTickers(): Promise<string[]> {
  const rows = await sql`SELECT DISTINCT ticker FROM theme_tickers`;
  return rows.map((r) => r.ticker);
}

export async function articleExists(hash: string): Promise<boolean> {
  const rows = await sql`SELECT 1 FROM scored_news WHERE article_hash = ${hash} LIMIT 1`;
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
}): Promise<void> { /* INSERT ... ON CONFLICT DO NOTHING */ }

export async function getRecentNewsForTicker(ticker: string): Promise<ScoredItem[]> { /* ... */ }

export async function listThemes(): Promise<Theme[]> { /* ... */ }
export async function getThemeMembership(themeId: string): Promise<TickerWithWeight[]> { /* ... */ }

export async function upsertThemeScore(args: { /* ... */ }): Promise<void> { /* ... */ }

export async function todaysCost(): Promise<{ scoring_cents: number; briefs_cents: number }> { /* ... */ }
export async function bumpScoringCost(cents: number): Promise<void> { /* ... */ }
```

Keep this file thin — pure SQL + types, no business logic.
