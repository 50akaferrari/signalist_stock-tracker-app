import Link from 'next/link';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';
import { scoreLabel } from '@/lib/scoring';

interface ThemeCardProps {
  name: string;
  slug: string;
  score: number | null;
  coverage: number; // 0..1
  tickerCount: number;
  topNews: Array<{
    id: string;
    headline: string;
    sentiment: 'bullish' | 'bearish' | 'neutral';
    score: number;
  }>;
}

// scoreLabel() returns color strings like "emerald-700". Tailwind cannot pick
// up dynamic class names, so map to explicit text- classes.
const SCORE_COLOR_CLASS: Record<string, string> = {
  gray: 'text-muted-foreground',
  'emerald-700': 'text-emerald-700',
  'emerald-500': 'text-emerald-500',
  'amber-500': 'text-amber-500',
  'red-500': 'text-red-500',
  'red-700': 'text-red-700',
};

const SENTIMENT_DOT_CLASS: Record<'bullish' | 'bearish' | 'neutral', string> = {
  bullish: 'bg-emerald-500',
  bearish: 'bg-red-500',
  neutral: 'bg-amber-500',
};

function formatScore(score: number | null): string {
  if (score === null) return '—';
  return score > 0 ? `+${score}` : String(score);
}

export function ThemeCard({ name, slug, score, coverage, tickerCount, topNews }: ThemeCardProps) {
  const { label, color } = scoreLabel(score);
  const coveredCount = Math.round(coverage * tickerCount);

  return (
    <Link href={`/index/${slug}`} className="block focus:outline-none">
      <Card className="cursor-pointer transition-all hover:shadow-md hover:border-foreground/30 h-full">
        <CardHeader className="pb-2">
          <p className="text-xs uppercase tracking-wider text-muted-foreground">{name}</p>
        </CardHeader>
        <CardContent>
          <div className="flex items-baseline gap-3">
            <span className={cn('text-4xl font-bold', SCORE_COLOR_CLASS[color] ?? 'text-muted-foreground')}>
              {formatScore(score)}
            </span>
            <span className="text-sm text-muted-foreground">{label}</span>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            {score === null ? 'Awaiting' : `${coveredCount}/${tickerCount} covered`}
          </p>
          <Separator className="my-3" />
          {topNews.length === 0 ? (
            <p className="text-xs text-muted-foreground italic">No news yet</p>
          ) : (
            <ul className="space-y-2">
              {topNews.map((n) => (
                <li key={n.id} className="flex items-start gap-2 text-sm">
                  <span
                    className={cn('h-2 w-2 rounded-full mt-1.5 shrink-0', SENTIMENT_DOT_CLASS[n.sentiment])}
                    aria-hidden
                  />
                  <span className="truncate">{n.headline}</span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </Link>
  );
}
