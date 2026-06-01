import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { sql } from '@/db/queries';

function formatRelativeTime(d: Date): string {
  const diffMs = Date.now() - d.getTime();
  const mins = Math.round(diffMs / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} minute${mins === 1 ? '' : 's'} ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

export async function DailyBriefing() {
  const rows = await sql`
    SELECT brief_text, generated_at
    FROM daily_briefs
    WHERE brief_date = CURRENT_DATE
    ORDER BY generated_at DESC
    LIMIT 1
  `.catch((err) => {
    console.warn('[daily-briefing] query failed:', err);
    return [] as Array<{ brief_text: string; generated_at: string | Date }>;
  });
  const brief = rows[0] as
    | { brief_text: string; generated_at: string | Date }
    | undefined;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base font-semibold">Daily Briefing</CardTitle>
      </CardHeader>
      <CardContent>
        {brief ? (
          <>
            <p className="text-sm leading-relaxed">{brief.brief_text}</p>
            <p className="text-xs text-muted-foreground mt-3">
              Generated {formatRelativeTime(new Date(brief.generated_at))}
            </p>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            Awaiting today&apos;s brief — generated each morning at pre-market.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
