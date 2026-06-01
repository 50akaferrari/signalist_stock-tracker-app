import { cn } from '@/lib/utils';
import { scoreLabel } from '@/lib/scoring';

interface NewsRowProps {
  id: string;
  headline: string;
  sentiment: 'bullish' | 'bearish' | 'neutral';
  score: number;
  severity: number;
  impact: number;
  confidence: number;
  source: string;
  source_url: string;
  published_at: Date;
  reasoning: string;
  key_themes: string[];
}

const SENTIMENT_DOT_CLASS: Record<NewsRowProps['sentiment'], string> = {
  bullish: 'bg-emerald-500',
  bearish: 'bg-red-500',
  neutral: 'bg-amber-500',
};

const SCORE_TEXT_CLASS_MAP: Record<string, string> = {
  gray: 'text-muted-foreground',
  'emerald-700': 'text-emerald-700',
  'emerald-500': 'text-emerald-500',
  'amber-500': 'text-amber-500',
  'red-500': 'text-red-500',
  'red-700': 'text-red-700',
};

function relativeTime(date: Date): string {
  const diffMs = Date.now() - date.getTime();
  const diffSec = Math.round(diffMs / 1000);
  const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  if (diffSec < 60) return rtf.format(-diffSec, 'second');
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return rtf.format(-diffMin, 'minute');
  const diffHour = Math.round(diffMin / 60);
  if (diffHour < 24) return rtf.format(-diffHour, 'hour');
  const diffDay = Math.round(diffHour / 24);
  return rtf.format(-diffDay, 'day');
}

function formatScore(score: number): string {
  return score > 0 ? `+${score}` : String(score);
}

export function NewsRow(props: NewsRowProps) {
  const { headline, sentiment, score, severity, impact, confidence, source, source_url, published_at, reasoning, key_themes } = props;
  const { label, color } = scoreLabel(score);
  const publishedDate = published_at instanceof Date ? published_at : new Date(published_at);

  return (
    <article className="border-b border-border/60 pb-4 last:border-b-0">
      <div className="flex items-start gap-3">
        <span
          className={cn('h-2.5 w-2.5 rounded-full mt-1.5 shrink-0', SENTIMENT_DOT_CLASS[sentiment])}
          aria-hidden
        />
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex items-baseline gap-3 flex-wrap">
            <a
              href={source_url}
              target="_blank"
              rel="noopener noreferrer"
              className="text-base font-medium hover:underline underline-offset-4 decoration-muted-foreground/40"
            >
              {headline}
            </a>
            <span className={cn('text-sm font-semibold', SCORE_TEXT_CLASS_MAP[color] ?? 'text-muted-foreground')}>
              {formatScore(score)}
            </span>
            <span className="text-xs text-muted-foreground">{label}</span>
          </div>
          <p className="text-xs text-muted-foreground">
            {source} · {relativeTime(publishedDate)} · severity {severity} · impact {impact} · conf {confidence.toFixed(2)}
          </p>
          {reasoning && (
            <p className="text-sm text-muted-foreground/90 leading-relaxed">{reasoning}</p>
          )}
          {key_themes.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {key_themes.map((t) => (
                <span
                  key={t}
                  className="text-[11px] px-1.5 py-0.5 rounded-sm bg-muted text-muted-foreground"
                >
                  {t}
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}
