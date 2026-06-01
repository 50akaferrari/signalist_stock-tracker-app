import { cn } from '@/lib/utils';

interface LastUpdatedBadgeProps {
  ts: Date | null | undefined;
  className?: string;
}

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

export function LastUpdatedBadge({ ts, className }: LastUpdatedBadgeProps) {
  if (!ts) return <span className={cn('text-xs text-muted-foreground', className)}>Never updated</span>;
  const date = ts instanceof Date ? ts : new Date(ts);
  return (
    <span className={cn('text-xs text-muted-foreground', className)} title={date.toISOString()}>
      Last updated {relativeTime(date)}
    </span>
  );
}
