# Scoring Output Schema

The LLM returns this structure for every news article it scores. Drives database storage, frontend rendering, and aggregation math.

---

## JSON Schema (canonical)

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "title": "NewsScore",
  "type": "object",
  "required": [
    "sentiment", "score", "severity", "impact",
    "confidence", "time_horizon", "ticker_relevance",
    "key_themes", "reasoning"
  ],
  "properties": {
    "sentiment": {
      "type": "string",
      "enum": ["bullish", "bearish", "neutral"]
    },
    "score": {
      "type": "integer",
      "minimum": -100,
      "maximum": 100
    },
    "severity": {
      "type": "integer",
      "minimum": 1,
      "maximum": 10
    },
    "impact": {
      "type": "integer",
      "minimum": 1,
      "maximum": 10
    },
    "confidence": {
      "type": "number",
      "minimum": 0.0,
      "maximum": 1.0
    },
    "time_horizon": {
      "type": "string",
      "enum": ["short", "medium", "long"]
    },
    "ticker_relevance": {
      "type": "object",
      "additionalProperties": {
        "type": "number",
        "minimum": 0.0,
        "maximum": 1.0
      }
    },
    "key_themes": {
      "type": "array",
      "items": { "type": "string" },
      "minItems": 1,
      "maxItems": 4
    },
    "reasoning": {
      "type": "string",
      "maxLength": 240
    }
  }
}
```

## TypeScript types (drop into Signalist)

```ts
export type Sentiment = "bullish" | "bearish" | "neutral";
export type TimeHorizon = "short" | "medium" | "long";

export interface NewsScore {
  sentiment: Sentiment;
  score: number;              // -100..100
  severity: number;           // 1..10
  impact: number;             // 1..10
  confidence: number;         // 0.0..1.0
  time_horizon: TimeHorizon;
  ticker_relevance: Record<string, number>;
  key_themes: string[];
  reasoning: string;
}

export interface ScoredNewsItem {
  id: string;                 // UUID
  article_hash: string;       // for dedup
  headline: string;
  source: string;             // RSS feed name
  source_url: string;
  published_at: string;       // ISO 8601
  scored_at: string;          // ISO 8601
  body_excerpt: string;       // first 500 chars stored
  tickers: string[];          // tickers we asked about
  score: NewsScore;           // LLM output
  llm_model: string;          // e.g. "gpt-4o-mini"
  llm_cost_cents: number;     // tracked for budget
}
```

## Zod validation (runtime, for Signalist API routes)

```ts
import { z } from "zod";

export const NewsScoreSchema = z.object({
  sentiment: z.enum(["bullish", "bearish", "neutral"]),
  score: z.number().int().min(-100).max(100),
  severity: z.number().int().min(1).max(10),
  impact: z.number().int().min(1).max(10),
  confidence: z.number().min(0).max(1),
  time_horizon: z.enum(["short", "medium", "long"]),
  ticker_relevance: z.record(z.string(), z.number().min(0).max(1)),
  key_themes: z.array(z.string()).min(1).max(4),
  reasoning: z.string().max(240),
});
```

## Database table (Postgres / Vercel Postgres)

```sql
CREATE TABLE scored_news (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  article_hash    TEXT UNIQUE NOT NULL,    -- sha256(headline + source + published_at)
  headline        TEXT NOT NULL,
  source          TEXT NOT NULL,
  source_url      TEXT NOT NULL,
  published_at    TIMESTAMPTZ NOT NULL,
  scored_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  body_excerpt    TEXT NOT NULL,
  tickers         TEXT[] NOT NULL,
  -- score blob
  sentiment       TEXT NOT NULL,
  score           SMALLINT NOT NULL,
  severity        SMALLINT NOT NULL,
  impact          SMALLINT NOT NULL,
  confidence      REAL NOT NULL,
  time_horizon    TEXT NOT NULL,
  ticker_relevance JSONB NOT NULL,
  key_themes      TEXT[] NOT NULL,
  reasoning       TEXT NOT NULL,
  -- ops
  llm_model       TEXT NOT NULL,
  llm_cost_cents  REAL NOT NULL DEFAULT 0
);

CREATE INDEX idx_scored_news_published ON scored_news(published_at DESC);
CREATE INDEX idx_scored_news_tickers ON scored_news USING GIN(tickers);
CREATE INDEX idx_scored_news_themes ON scored_news USING GIN(key_themes);
```

## Dedup hash

```
article_hash = sha256(
  lowercase(strip_punctuation(headline)) + "|" +
  source.toLowerCase() + "|" +
  published_at.toISODate()
)
```

If same article appears from another source within 24h, count once but track all sources for the rolling feed.
