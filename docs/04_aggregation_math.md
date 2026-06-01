# Index Score Aggregation Math

How individual news scores roll up into a single bullish/bearish score for a custom index (e.g., "AI", "Space", "Crypto Majors").

**Goal:** one number per index, in the range `-100` to `+100`, that meaningfully reflects current sentiment + magnitude across the index's holdings.

---

## The pipeline

```
RSS news + StockTwits  →  per-article LLM scoring  →  per-ticker rollup  →  per-index rollup  →  UI gauge
```

We compute scores at TWO levels:

1. **Per-ticker score** — aggregates news about one ticker
2. **Per-index score** — aggregates per-ticker scores across the index's tickers

---

## Per-ticker score

For each ticker, take **the top 10 most-impactful scored news items in the last 72 hours**.

For each news item `i`, compute a **weighted contribution**:

```
weight_i  = severity_i × impact_i × confidence_i × ticker_relevance_i,T × decay(age_i)
contribution_i = score_i × weight_i
```

Then:

```
ticker_score_T = Σ contribution_i / Σ weight_i
```

If no news in 72h → `ticker_score_T = null` (UI shows "no recent news").

### Decay function

Recent news matters more. Half-life depends on `time_horizon`:

| time_horizon | half-life |
|---|---|
| short | 24h |
| medium | 72h |
| long | 14 days |

```
decay(age_hours, horizon) = 0.5 ^ (age_hours / half_life_hours(horizon))
```

So a `short` news item from 24h ago contributes half as much as one from now. After 72h it's at ~12.5%.

### Top-10 selection

If a ticker has >10 news items in 72h, keep the 10 with the highest `severity × impact × confidence` (pre-decay). This prevents low-stakes news from drowning out catalysts.

### Confidence floor

Drop any news with `confidence < 0.3`. We don't want sketchy rumors moving scores.

---

## Per-index score

For an index `I` with tickers `T_1...T_n` (each with optional weight `w_T`, default = 1):

```
index_score_I = Σ (ticker_score_T × w_T × news_coverage_T) / Σ (w_T × news_coverage_T)
```

Where `news_coverage_T` = `min(news_count_T, 10) / 10`. This down-weights tickers with sparse news.

If `< 3 tickers` have any news → `index_score_I = null` (UI shows "Awaiting coverage").

---

## Mapping score to label

| Score | Label | Color |
|---|---|---|
| `+70` to `+100` | Strongly Bullish | dark green |
| `+30` to `+69` | Bullish | green |
| `-29` to `+29` | Neutral | amber |
| `-69` to `-30` | Bearish | red |
| `-100` to `-70` | Strongly Bearish | dark red |

---

## Worked example — "AI" index

**Index:** AI = `{NVDA, MSFT, GOOGL, PLTR}` (equal weight)

### Per-ticker rollups (hypothetical)

| Ticker | News count (72h) | ticker_score |
|---|---|---|
| NVDA | 8 | +52 (Bullish, post-earnings beat) |
| MSFT | 4 | +15 (Neutral, AI product news) |
| GOOGL | 2 | -8 (Neutral, light coverage) |
| PLTR | 6 | +30 (Mild Bullish, contract win) |

### Index calculation

```
news_coverage: NVDA=1.0, MSFT=0.4, GOOGL=0.2, PLTR=0.6
numerator   = 52×1×1.0 + 15×1×0.4 + (-8)×1×0.2 + 30×1×0.6
            = 52 + 6 - 1.6 + 18
            = 74.4

denominator = 1×1.0 + 1×0.4 + 1×0.2 + 1×0.6 = 2.2

index_score = 74.4 / 2.2 = 33.8  →  Bullish
```

PLTR and NVDA dominate because they have more news coverage. GOOGL's near-zero contribution barely moves the needle. This is the desired behavior.

---

## Top performers within an index

For the "top performers" leaderboard on each index page:

```
performer_score_T = ticker_score_T × news_coverage_T
```

Sort descending. Show top 5 and bottom 5. This rewards tickers with both high score AND meaningful news coverage.

---

## Recomputation triggers

Recompute index scores when:

1. New scored news item is inserted (incremental: only re-aggregate affected tickers + indexes)
2. Hourly cron (full recompute as safety net)
3. Index membership changes (user adds/removes ticker)

Cache `(index_id, score, computed_at)` in a `theme_scores` table. Frontend reads from cache.

---

## Edge cases & rules

| Edge case | Rule |
|---|---|
| News mentions a ticker but `ticker_relevance < 0.3` | Don't count toward that ticker's score |
| Same article from 5 sources | Dedup by `article_hash`; count once but display all source links |
| Single huge news event (`severity=10, impact=10`) | Can dominate score — that's correct behavior |
| All news bullish but stale (>72h) | Decay drives score back to 0; score = null after 72h with no fresh news |
| Brand new index, no news yet | `index_score = null`, UI says "Indexing... check back soon" |
| User adds 1 ticker to an index | Re-aggregate that index next hourly cron, or trigger immediate recompute |

---

## SQL — index score recompute (pseudocode)

```sql
-- Per-ticker score (computed in app code, this is illustrative)
WITH ticker_news AS (
  SELECT
    unnest(tickers) AS ticker,
    score,
    severity,
    impact,
    confidence,
    ticker_relevance,
    time_horizon,
    EXTRACT(EPOCH FROM (NOW() - published_at)) / 3600.0 AS age_hours
  FROM scored_news
  WHERE published_at > NOW() - INTERVAL '72 hours'
    AND confidence >= 0.3
),
weighted AS (
  SELECT
    ticker,
    score,
    severity * impact * confidence
      * (ticker_relevance->>ticker)::float
      * POWER(0.5, age_hours / CASE
          WHEN time_horizon = 'short' THEN 24.0
          WHEN time_horizon = 'medium' THEN 72.0
          ELSE 336.0 END)
      AS weight
  FROM ticker_news
)
SELECT
  ticker,
  SUM(score * weight) / NULLIF(SUM(weight), 0) AS ticker_score,
  COUNT(*) AS news_count
FROM weighted
GROUP BY ticker;
```

App code then combines `ticker_score × news_coverage × index_weight` to produce the final `index_score`.

---

## What we explicitly are NOT doing in v1

- **No price momentum factor.** Pure news-driven score.
- **No social-media-only score.** StockTwits feeds into the same scorer as news.
- **No "predict tomorrow's return."** We're scoring sentiment severity, not making forecasts.
- **No volatility adjustment.** A bullish call on TSLA and on KO weighted the same. (v2 candidate.)
