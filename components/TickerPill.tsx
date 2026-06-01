import { cn } from '@/lib/utils';
import { Separator } from '@/components/ui/separator';
import { fmtPrice, fmtChange, fmtMarketCap } from '@/lib/format';

interface TickerPillProps {
  ticker: string;
  score: number | null;
  newsCount: number;
  price?: number | null;
  changePercent?: number | null;
  marketCap?: number | null;
}

const SCORE_TEXT_CLASS = (score: number | null): string => {
  if (score === null) return 'text-muted-foreground';
  if (score >= 70) return 'text-emerald-700';
  if (score >= 30) return 'text-emerald-500';
  if (score >= -29) return 'text-amber-500';
  if (score >= -69) return 'text-red-500';
  return 'text-red-700';
};

function formatScore(score: number | null): string {
  if (score === null) return '—';
  return score > 0 ? `+${score}` : String(score);
}

export function TickerPill({
  ticker,
  score,
  newsCount,
  price = null,
  changePercent = null,
  marketCap = null,
}: TickerPillProps) {
  const change = fmtChange(changePercent);
  const hasAnyQuote = price !== null || changePercent !== null || marketCap !== null;

  return (
    <div className="rounded-md border bg-card p-3 flex flex-col items-start gap-1">
      <span className="font-mono text-sm font-semibold tracking-tight">{ticker}</span>
      <span className={cn('text-xl font-bold leading-none', SCORE_TEXT_CLASS(score))}>
        {formatScore(score)}
      </span>
      <span className="text-[11px] text-muted-foreground">
        {newsCount === 0 ? 'no news' : `${newsCount} news`}
      </span>

      {hasAnyQuote && (
        <>
          <Separator className="my-2" />
          <div className="w-full flex items-baseline justify-between gap-2">
            <span className="text-sm font-medium tabular-nums">{fmtPrice(price)}</span>
            <span
              className={cn(
                'text-xs font-medium tabular-nums',
                change.positive === null && 'text-muted-foreground',
                change.positive === true && 'text-emerald-500',
                change.positive === false && 'text-red-500'
              )}
            >
              {change.positive === true && '↑ '}
              {change.positive === false && '↓ '}
              {change.text}
            </span>
          </div>
          {marketCap !== null && (
            <span className="text-[11px] text-muted-foreground">{fmtMarketCap(marketCap)} cap</span>
          )}
        </>
      )}
    </div>
  );
}
