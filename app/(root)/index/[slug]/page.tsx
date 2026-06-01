import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getThemeFullDetail } from '@/db/queries';
import { getQuoteForTicker } from '@/lib/actions/quote';
import { TickerPill } from '@/components/TickerPill';
import { NewsRow } from '@/components/NewsRow';
import { LastUpdatedBadge } from '@/components/LastUpdatedBadge';
import { scoreLabel } from '@/lib/scoring';
import { cn } from '@/lib/utils';

export const dynamic = 'force-dynamic';

const SCORE_TEXT_CLASS_MAP: Record<string, string> = {
  gray: 'text-muted-foreground',
  'emerald-700': 'text-emerald-700',
  'emerald-500': 'text-emerald-500',
  'amber-500': 'text-amber-500',
  'red-500': 'text-red-500',
  'red-700': 'text-red-700',
};

function formatScore(score: number | null): string {
  if (score === null) return '—';
  return score > 0 ? `+${score}` : String(score);
}

export default async function IndexDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const detail = await getThemeFullDetail(slug);
  if (!detail) notFound();

  const { theme, score, tickers, topNews, totalScoredLast72h, computedAt } = detail;
  const { label, color } = scoreLabel(score);

  const coveredCount = tickers.filter((t) => t.score !== null).length;
  const coveragePct = tickers.length === 0 ? 0 : Math.round((coveredCount / tickers.length) * 100);

  const quotes = await Promise.all(
    tickers.map((t) =>
      getQuoteForTicker(t.ticker).catch(() => ({
        symbol: t.ticker,
        price: null,
        changePercent: null,
        marketCap: null,
      }))
    )
  );
  const quoteByTicker = new Map(quotes.map((q) => [q.symbol, q]));

  return (
    <main className="container mx-auto py-8 space-y-8 max-w-5xl">
      <div className="flex items-center justify-between">
        <Link href="/" className="text-sm text-muted-foreground hover:text-foreground">
          ← Back to dashboard
        </Link>
        <LastUpdatedBadge ts={computedAt} />
      </div>

      <header className="space-y-3">
        <p className="text-sm uppercase tracking-wider text-muted-foreground">{theme.name}</p>
        <div className="flex items-baseline gap-4">
          <span className={cn('text-6xl font-bold', SCORE_TEXT_CLASS_MAP[color] ?? 'text-muted-foreground')}>
            {formatScore(score)}
          </span>
          <span className="text-2xl text-muted-foreground">{label}</span>
        </div>
        {theme.description && (
          <p className="text-sm text-muted-foreground max-w-prose">{theme.description}</p>
        )}
        <p className="text-sm text-muted-foreground">
          Coverage: {coveredCount} of {tickers.length} tickers ({coveragePct}%) · {totalScoredLast72h} scored articles last 72h
        </p>
      </header>

      <section>
        <h2 className="text-lg font-semibold mb-4">Per-ticker breakdown</h2>
        {tickers.length === 0 ? (
          <p className="text-sm text-muted-foreground">No tickers configured.</p>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-3">
            {tickers.map((t) => {
              const q = quoteByTicker.get(t.ticker);
              return (
                <TickerPill
                  key={t.ticker}
                  ticker={t.ticker}
                  score={t.score}
                  newsCount={t.newsCount}
                  price={q?.price ?? null}
                  changePercent={q?.changePercent ?? null}
                  marketCap={q?.marketCap ?? null}
                />
              );
            })}
          </div>
        )}
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-4">Top news</h2>
        {topNews.length === 0 ? (
          <p className="text-sm text-muted-foreground">No scored news yet for this theme.</p>
        ) : (
          <div className="space-y-4">
            {topNews.map((n) => (
              <NewsRow key={n.id} {...n} />
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
