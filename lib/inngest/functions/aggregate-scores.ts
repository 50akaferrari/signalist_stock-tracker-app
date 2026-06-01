/**
 * lib/inngest/functions/aggregate-scores.ts
 *
 * Per-theme rollup. See docs/08_news_pipeline.md §3.
 *
 * Trigger: cron "every 5 minutes" (pure SQL+JS, no LLM cost) and
 * manual event `manual/aggregate-scores`.
 *
 * For each theme:
 *   - aggregateTickerScore() per member ticker on its recent scored news
 *   - aggregateIndexScore() across the ticker scores → theme score + coverage
 *   - top_news_ids = top 10 across the theme by severity × impact × confidence
 *
 * Pure math + a few queries. No LLM calls.
 */

import { inngest } from '@/lib/inngest/client';
import {
  aggregateTickerScore,
  aggregateIndexScore,
} from '@/lib/scoring';
import {
  listThemes,
  getThemeMembership,
  getRecentScoredNewsForTicker,
  upsertThemeScore,
  type ScoredNewsWithId,
} from '@/db/queries';

function articleRank(item: ScoredNewsWithId): number {
  return item.score.severity * item.score.impact * item.score.confidence;
}

export const aggregateScores = inngest.createFunction(
  { id: 'aggregate-scores', triggers: [{ cron: '*/5 * * * *' }, { event: 'manual/aggregate-scores' }] },
  async ({ step }) => {
    const themes = await step.run('list-themes', listThemes);
    if (themes.length === 0) return { themesProcessed: 0, results: [] };

    const computed = await step.run('compute-per-theme', async () => {
      const out: Array<{
        theme_id: string;
        name: string;
        score: number | null;
        coverage: number;
        top_news_ids: string[];
        newsCount: number;
      }> = [];

      for (const theme of themes) {
        const membership = await getThemeMembership(theme.id);
        if (membership.length === 0) {
          out.push({ theme_id: theme.id, name: theme.name, score: null, coverage: 0, top_news_ids: [], newsCount: 0 });
          continue;
        }

        const tickerScores: Array<{ ticker: string; score: number | null; newsCount: number }> = [];
        // Map keeps best-rank per article id across all member tickers.
        const candidatePool = new Map<string, { item: ScoredNewsWithId; rank: number }>();
        let themeNewsCount = 0;

        for (const { ticker } of membership) {
          const items = await getRecentScoredNewsForTicker(ticker);
          const result = aggregateTickerScore(ticker, items);
          tickerScores.push({ ticker, score: result.score, newsCount: result.newsCount });
          themeNewsCount += result.newsCount;

          // Replicate aggregateTickerScore's top-10 selection logic for this ticker
          // so we can capture article IDs (the scoring function returns score+count only).
          const tickerTops = items
            .filter((i) => i.score.confidence >= 0.3)
            .filter((i) => (i.score.ticker_relevance[ticker] ?? 0) >= 0.3)
            .map((i) => ({ item: i, rank: articleRank(i) }))
            .sort((a, b) => b.rank - a.rank)
            .slice(0, 10);

          for (const t of tickerTops) {
            const existing = candidatePool.get(t.item.id);
            if (!existing || existing.rank < t.rank) candidatePool.set(t.item.id, t);
          }
        }

        const indexResult = aggregateIndexScore(tickerScores, membership);

        // Re-rank theme-wide and keep top 10
        const top_news_ids = Array.from(candidatePool.values())
          .sort((a, b) => b.rank - a.rank)
          .slice(0, 10)
          .map((x) => x.item.id);

        out.push({
          theme_id: theme.id,
          name: theme.name,
          score: indexResult.score,
          coverage: indexResult.coverage,
          top_news_ids,
          newsCount: themeNewsCount,
        });
      }

      return out;
    });

    await step.run('upsert-scores', async () => {
      for (const c of computed) {
        await upsertThemeScore({
          theme_id: c.theme_id,
          score: c.score,
          coverage: c.coverage,
          top_news_ids: c.top_news_ids,
        });
      }
    });

    return {
      themesProcessed: computed.length,
      results: computed.map((c) => ({
        name: c.name,
        score: c.score,
        coverage: Number(c.coverage.toFixed(2)),
        newsCount: c.newsCount,
        topNewsCount: c.top_news_ids.length,
      })),
    };
  }
);
