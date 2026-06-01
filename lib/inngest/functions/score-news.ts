/**
 * lib/inngest/functions/score-news.ts
 *
 * Event-driven Claude scorer. One run per article emitted by poll-news.
 * See docs/08_news_pipeline.md §2.
 *
 * Trigger: event `news.article.found`
 * Throttle: 50 concurrent / 1m globally (Claude rate-limit protection)
 * Budget: $1/day hard ceiling via llm_cost_log circuit breaker
 */

import { inngest } from '@/lib/inngest/client';
import { scoreArticle, type ArticleInput } from '@/lib/scoring';
import { insertScoredNews, todaysCost, bumpScoringCost } from '@/db/queries';
import { articleHash } from '@/lib/inngest/article-hash';

const DAILY_COST_CAP_CENTS = 100; // $1/day → $30/mo hard ceiling

interface ArticleFoundData {
  headline: string;
  source: string;
  url: string;
  published_at: string;
  body: string;
  tickers: string[];
}

export const scoreNews = inngest.createFunction(
  {
    id: 'score-news',
    throttle: {
      limit: 50,
      period: '1m',
      key: 'global',
    },
    triggers: [{ event: 'news.article.found' }],
  },
  async ({ event, step }) => {
    const data = event.data as ArticleFoundData;
    const { headline, source, url, published_at, body, tickers } = data;

    // ── Cost circuit breaker ─────────────────────────────────────────
    const cost = await step.run('check-budget', () => todaysCost());
    const todayTotal = cost.scoring_cents + cost.briefs_cents;
    if (todayTotal > DAILY_COST_CAP_CENTS) {
      console.warn(
        `score-news: daily LLM cost cap hit ($${(todayTotal / 100).toFixed(2)} / $${(DAILY_COST_CAP_CENTS / 100).toFixed(2)}). Skipping "${headline.slice(0, 80)}"`
      );
      return { skipped: true, reason: 'daily-cap', todayCents: todayTotal };
    }

    // ── Score via Claude ─────────────────────────────────────────────
    const input: ArticleInput = {
      headline,
      source,
      publishedAt: published_at,
      tickers,
      body: (body || '').slice(0, 500),
    };

    const result = await step.run('score', () => scoreArticle(input));

    const hash = articleHash(headline, source, published_at);
    const failed = result.score.key_themes?.[0] === 'scoring-failed';

    if (failed) {
      console.error(
        `score-news: scoring failed for "${headline.slice(0, 80)}" — ${result.score.reasoning}`
      );
    }

    // ── Persist (always, even on failure, for audit trail) ──────────
    await step.run('insert-scored-news', () =>
      insertScoredNews({
        article_hash: hash,
        headline,
        source,
        source_url: url,
        published_at,
        body_excerpt: input.body,
        tickers,
        score: result.score,
        llm_model: result.modelUsed,
        llm_cost_cents: result.costCents,
      })
    );

    // ── Bump cost log (only when a real LLM call landed) ────────────
    if (result.costCents > 0) {
      await step.run('bump-cost', () => bumpScoringCost(result.costCents));
    }

    // ── Debounced rollup: signal aggregator that fresh news landed.
    // Inngest collapses rapid-fire events; aggregate-scores is idempotent.
    await step.sendEvent('trigger-aggregate', {
      name: 'manual/aggregate-scores',
      data: { reason: 'post-score' },
    });

    return {
      headline: headline.slice(0, 80),
      sentiment: result.score.sentiment,
      score: result.score.score,
      confidence: result.score.confidence,
      costCents: result.costCents,
      failed,
    };
  }
);
