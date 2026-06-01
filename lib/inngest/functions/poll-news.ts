/**
 * lib/inngest/functions/poll-news.ts
 *
 * Hourly Finnhub poll → dedup by article_hash → emit `news.article.found`
 * events with multi-ticker context. See docs/08_news_pipeline.md §1.
 *
 * Triggers: cron `0 * * * *` and manual event `manual/poll-news`.
 */

import pLimit from 'p-limit';
import { inngest } from '@/lib/inngest/client';
import { getNews } from '@/lib/actions/finnhub.actions';
import { getAllTickers, articleExists } from '@/db/queries';
import { articleHash } from '@/lib/inngest/article-hash';

const FETCH_CONCURRENCY = 5;
const RATE_LIMIT_RETRY_MS = 10_000;

function escapeForRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function fetchTickerNewsWith429Retry(ticker: string): Promise<MarketNewsArticle[]> {
  try {
    return await getNews([ticker]);
  } catch (err) {
    const msg = String((err as Error)?.message || err);
    if (msg.includes('429')) {
      await new Promise((r) => setTimeout(r, RATE_LIMIT_RETRY_MS));
      try {
        return await getNews([ticker]);
      } catch (retryErr) {
        console.warn(`poll-news: getNews retry failed for ${ticker}:`, retryErr);
        return [];
      }
    }
    console.warn(`poll-news: getNews failed for ${ticker}:`, err);
    return [];
  }
}

interface EmitEvent {
  name: 'news.article.found';
  data: {
    headline: string;
    source: string;
    url: string;
    published_at: string;
    body: string;
    tickers: string[];
  };
}

export const pollNews = inngest.createFunction(
  { id: 'poll-news', triggers: [{ cron: '0 * * * *' }, { event: 'manual/poll-news' }] },
  async ({ step }) => {
    const tickers = await step.run('get-tickers', getAllTickers);

    if (tickers.length === 0) {
      return { tickersChecked: 0, articlesFetched: 0, uniqueArticles: 0, emitted: 0 };
    }

    const collected = await step.run('fetch-and-dedup', async () => {
      const limit = pLimit(FETCH_CONCURRENCY);
      const fetchResults = await Promise.all(
        tickers.map((ticker) =>
          limit(async () => ({ ticker, articles: await fetchTickerNewsWith429Retry(ticker) }))
        )
      );

      const seenHashes = new Set<string>();
      const events: EmitEvent[] = [];
      let totalArticles = 0;

      for (const { ticker: primaryTicker, articles } of fetchResults) {
        for (const article of articles) {
          totalArticles++;
          const isoDate = new Date(article.datetime * 1000).toISOString();
          const hash = articleHash(article.headline, article.source, isoDate);

          if (seenHashes.has(hash)) continue;
          seenHashes.add(hash);

          if (await articleExists(hash)) continue;

          // Multi-ticker matching: scan summary + related for other tickers in our universe
          const haystack = `${article.summary || ''} ${article.related || ''}`.toUpperCase();
          const matchedTickers = new Set<string>([primaryTicker]);
          for (const other of tickers) {
            if (other === primaryTicker) continue;
            const re = new RegExp(`\\b${escapeForRegex(other)}\\b`);
            if (re.test(haystack)) matchedTickers.add(other);
          }

          events.push({
            name: 'news.article.found',
            data: {
              headline: article.headline,
              source: article.source,
              url: article.url,
              published_at: isoDate,
              body: article.summary,
              tickers: Array.from(matchedTickers),
            },
          });
        }
      }

      return { totalArticles, uniqueArticles: seenHashes.size, events };
    });

    if (collected.events.length > 0) {
      await step.sendEvent('emit-articles', collected.events);
    }

    return {
      tickersChecked: tickers.length,
      articlesFetched: collected.totalArticles,
      uniqueArticles: collected.uniqueArticles,
      emitted: collected.events.length,
    };
  }
);
