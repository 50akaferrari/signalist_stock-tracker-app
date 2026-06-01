/**
 * lib/scoring/index.ts — drop-in module for the forked Signalist app.
 *
 * Provides:
 *   - SCORING_SYSTEM_PROMPT   the system message
 *   - buildUserMessage()      formats a news article into the user message
 *   - NewsScoreSchema         Zod runtime validation
 *   - scoreArticle()          one-shot call to Claude Haiku 4.5
 *
 * Uses Anthropic SDK with prompt caching on the system message to
 * drastically reduce input token cost on repeated scoring.
 *
 * Cost target: ~$0.0005-$0.001 per call on claude-haiku-4-5 with cache hits.
 * At ~300 articles/day (article-level dedup) = ~$5-9/mo. Fits $30 budget.
 */

import { z } from "zod";
import Anthropic from "@anthropic-ai/sdk";

// ─────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────

export const NewsScoreSchema = z.object({
  sentiment: z.enum(["bullish", "bearish", "neutral"]),
  score: z.number().int().min(-100).max(100),
  severity: z.number().int().min(1).max(10),
  impact: z.number().int().min(1).max(10),
  confidence: z.number().min(0).max(1),
  time_horizon: z.enum(["short", "medium", "long"]),
  ticker_relevance: z.record(z.string(), z.number().min(0).max(1)),
  key_themes: z.array(z.string()).min(1).max(4),
  reasoning: z.string().max(400),
});

export type NewsScore = z.infer<typeof NewsScoreSchema>;

export interface ArticleInput {
  headline: string;
  source: string;
  publishedAt: string; // ISO 8601
  tickers: string[];
  body: string; // first 500 chars
}

// ─────────────────────────────────────────────────────────────────────
// Prompts
// ─────────────────────────────────────────────────────────────────────

export const SCORING_SYSTEM_PROMPT = `You are a senior financial news analyst. Your job is to score a single news article for its impact on the specified tickers.

Return ONLY valid JSON matching this exact schema. No markdown, no preface, no commentary outside the JSON.

{
  "sentiment": "bullish" | "bearish" | "neutral",
  "score": <integer from -100 to +100>,
  "severity": <integer 1-10>,
  "impact": <integer 1-10>,
  "confidence": <float 0.0-1.0>,
  "time_horizon": "short" | "medium" | "long",
  "ticker_relevance": { "TICKER": <float 0.0-1.0> },
  "key_themes": [<string>, ...],
  "reasoning": "<one or two sentences, max 200 chars, ALWAYS within 240>"
}

SCORING GUIDE
- score: directional view for the ticker(s). +100 strongly bullish, 0 neutral, -100 strongly bearish.
- severity: how big an event in absolute terms. 1 minor, 10 major (earnings/M&A/regulation/leadership/lawsuit/major product).
- impact: how much could move price next 1-5 trading days. 1 negligible, 10 major catalyst.
- confidence: certainty. Cap at 0.5 for rumors/speculation/unsourced claims.
- time_horizon: short (<5 days), medium (5-30 days), long (>30 days).
- ticker_relevance: 0.0 not really about this ticker, 1.0 primary subject. Tangential mention < 0.3.
- key_themes: 1-4 short labels (earnings, regulation, M&A, product-launch, macro, guidance-cut, leadership, legal-risk).

BIAS RULES
- Default to neutral when ambiguous.
- "Beat estimates" alone = moderate bullish (+30 to +50). Magnitude matters.
- "Missed estimates" alone = moderate bearish (-30 to -50).
- Macro news affecting sector → lower per-ticker impact, broader theme.
- Rumor / "people familiar" / speculation → confidence ≤ 0.5.
- Already-announced news → severity 1-3, impact 1-3.
- Default moderate bullish/bearish (no major catalyst) caps at ±25, not ±35. Reserve ±30 to ±60 for material catalysts (earnings beats/misses, M&A confirmed, leadership exit, major regulatory action).
- Macro news affecting an entire sector: per-ticker impact must be ≤ 4, ticker_relevance ≤ 0.3 unless ticker is explicitly named in the story.
- Minor product updates / incremental feature launches: score ≤ 20, even if sentiment is positive.
- Pre-market/after-hours → time_horizon="short".
- If article is mostly about a different ticker, drop ticker_relevance for the queried ticker.`;

export function buildUserMessage(article: ArticleInput): string {
  return [
    `HEADLINE: ${article.headline}`,
    `SOURCE: ${article.source}`,
    `PUBLISHED: ${article.publishedAt}`,
    `TICKERS_IN_CONTEXT: ${article.tickers.join(", ")}`,
    `CONTENT: ${article.body.slice(0, 500)}`,
  ].join("\n");
}

// ─────────────────────────────────────────────────────────────────────
// LLM call (Anthropic Claude Haiku 4.5)
// ─────────────────────────────────────────────────────────────────────

const anthropic = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

// Pricing per 1M tokens (Claude Haiku 4.5, verify before launch)
const PRICING_PER_MTOK = {
  inputUncached: 1.0,    // $1.00 per million input tokens
  inputCached: 0.1,      // $0.10 per million cached input tokens (90% discount)
  inputCacheWrite: 1.25, // $1.25 per million tokens to write cache (one-time per cache lifetime)
  output: 5.0,           // $5.00 per million output tokens
};

export const SCORING_MODEL = "claude-haiku-4-5-20251001";

export async function scoreArticle(
  article: ArticleInput,
  opts: { model?: string; temperature?: number; maxRetries?: number } = {}
): Promise<{ score: NewsScore; costCents: number; modelUsed: string }> {
  const model = opts.model ?? SCORING_MODEL;
  const temperature = opts.temperature ?? 0.1;
  const maxRetries = opts.maxRetries ?? 2;

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const response = await anthropic.messages.create({
        model,
        max_tokens: 250,
        temperature: attempt === maxRetries ? 0 : temperature,
        // Cache the system prompt — saves 90% on input cost after first call
        system: [
          {
            type: "text",
            text: SCORING_SYSTEM_PROMPT,
            cache_control: { type: "ephemeral" },
          },
        ],
        messages: [
          { role: "user", content: buildUserMessage(article) },
        ],
      });

      // Extract text content from the response
      const textBlock = response.content.find((b) => b.type === "text");
      if (!textBlock || textBlock.type !== "text") {
        throw new Error("No text block in Claude response");
      }
      let raw = textBlock.text.trim();

      // Strip code fences if Claude wraps the JSON (it sometimes does despite instructions)
      raw = raw.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "");

      const parsed = JSON.parse(raw);

      // Strip any hallucinated tickers not in our context
      if (parsed.ticker_relevance && typeof parsed.ticker_relevance === "object") {
        const allowed = new Set(article.tickers);
        parsed.ticker_relevance = Object.fromEntries(
          Object.entries(parsed.ticker_relevance).filter(([k]) => allowed.has(k))
        );
      }

      const score = NewsScoreSchema.parse(parsed);

      // Cost calculation
      const u = response.usage as {
        input_tokens: number;
        output_tokens: number;
        cache_creation_input_tokens?: number;
        cache_read_input_tokens?: number;
      };
      const cacheReads = u.cache_read_input_tokens ?? 0;
      const cacheWrites = u.cache_creation_input_tokens ?? 0;
      const freshInput = u.input_tokens; // already excludes cache reads/writes
      const output = u.output_tokens;

      const costDollars =
        (freshInput * PRICING_PER_MTOK.inputUncached) / 1_000_000 +
        (cacheReads * PRICING_PER_MTOK.inputCached) / 1_000_000 +
        (cacheWrites * PRICING_PER_MTOK.inputCacheWrite) / 1_000_000 +
        (output * PRICING_PER_MTOK.output) / 1_000_000;

      return {
        score,
        costCents: costDollars * 100,
        modelUsed: model,
      };
    } catch (err) {
      lastError = err;
      if (attempt === maxRetries) break;
    }
  }

  // Fallback: neutral with confidence 0 so this article gets recorded but
  // contributes ~nothing to aggregations
  return {
    score: {
      sentiment: "neutral",
      score: 0,
      severity: 1,
      impact: 1,
      confidence: 0,
      time_horizon: "short",
      ticker_relevance: Object.fromEntries(article.tickers.map((t) => [t, 0])),
      key_themes: ["scoring-failed"],
      reasoning: `LLM scoring failed: ${String(lastError).slice(0, 180)}`,
    },
    costCents: 0,
    modelUsed: `${model}-failed`,
  };
}

// ─────────────────────────────────────────────────────────────────────
// Aggregation — per ticker → per index
// (Pure math, no LLM)
// ─────────────────────────────────────────────────────────────────────

const HALF_LIFE_HOURS: Record<NewsScore["time_horizon"], number> = {
  short: 24,
  medium: 72,
  long: 336,
};

export interface ScoredItem {
  publishedAt: Date;
  score: NewsScore;
}

export function aggregateTickerScore(
  ticker: string,
  items: ScoredItem[],
  now: Date = new Date()
): { score: number | null; newsCount: number } {
  const relevant = items
    .filter((i) => i.score.confidence >= 0.3)
    .filter((i) => (i.score.ticker_relevance[ticker] ?? 0) >= 0.3)
    .map((i) => {
      const ageHours = (now.getTime() - i.publishedAt.getTime()) / 3_600_000;
      const halfLife = HALF_LIFE_HOURS[i.score.time_horizon];
      const decay = Math.pow(0.5, ageHours / halfLife);
      const weight =
        i.score.severity *
        i.score.impact *
        i.score.confidence *
        (i.score.ticker_relevance[ticker] ?? 0) *
        decay;
      return {
        contribution: i.score.score * weight,
        weight,
        rank: i.score.severity * i.score.impact * i.score.confidence,
      };
    })
    .sort((a, b) => b.rank - a.rank)
    .slice(0, 10);

  if (relevant.length === 0) return { score: null, newsCount: 0 };

  const totalWeight = relevant.reduce((sum, r) => sum + r.weight, 0);
  if (totalWeight === 0) return { score: null, newsCount: relevant.length };

  const totalContribution = relevant.reduce((sum, r) => sum + r.contribution, 0);
  return {
    score: Math.round(totalContribution / totalWeight),
    newsCount: relevant.length,
  };
}

export interface TickerWithWeight {
  ticker: string;
  weight: number;
}

export function aggregateIndexScore(
  tickerScores: Array<{ ticker: string; score: number | null; newsCount: number }>,
  membership: TickerWithWeight[]
): { score: number | null; coverage: number } {
  let numerator = 0;
  let denominator = 0;
  let tickersWithNews = 0;

  for (const m of membership) {
    const t = tickerScores.find((ts) => ts.ticker === m.ticker);
    if (!t || t.score === null) continue;
    tickersWithNews++;
    const newsCoverage = Math.min(t.newsCount, 10) / 10;
    const effective = m.weight * newsCoverage;
    numerator += t.score * effective;
    denominator += effective;
  }

  if (tickersWithNews < Math.min(3, membership.length) || denominator === 0) {
    return { score: null, coverage: tickersWithNews / membership.length };
  }

  return {
    score: Math.round(numerator / denominator),
    coverage: tickersWithNews / membership.length,
  };
}

// ─────────────────────────────────────────────────────────────────────
// Label mapping
// ─────────────────────────────────────────────────────────────────────

export function scoreLabel(score: number | null): {
  label: string;
  color: string;
} {
  if (score === null) return { label: "Awaiting coverage", color: "gray" };
  if (score >= 70) return { label: "Strongly Bullish", color: "emerald-700" };
  if (score >= 30) return { label: "Bullish", color: "emerald-500" };
  if (score >= -29) return { label: "Neutral", color: "amber-500" };
  if (score >= -69) return { label: "Bearish", color: "red-500" };
  return { label: "Strongly Bearish", color: "red-700" };
}
