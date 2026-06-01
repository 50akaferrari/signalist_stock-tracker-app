import { sql } from '@/db/queries';
import { getEarningsCalendar } from '@/lib/actions/finnhub.actions';

export interface CalendarEvent {
  uid: string;
  title: string;
  description: string;
  url: string;
  start: Date;
  end: Date;
  isAllDay: boolean;
}

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';
if (process.env.NODE_ENV === 'production' && !process.env.NEXT_PUBLIC_APP_URL) {
  console.warn(
    '[calendar] NEXT_PUBLIC_APP_URL not set in production — calendar event URLs will be wrong'
  );
}

export async function assembleCalendarEvents(): Promise<CalendarEvent[]> {
  const events: CalendarEvent[] = [];
  events.push(...(await earningsEvents()));
  events.push(...(await massiveNewsEvents()));
  events.push(...(await bigThemeSwingEvents()));
  return events;
}

async function earningsEvents(): Promise<CalendarEvent[]> {
  const tickerRows = await sql`SELECT DISTINCT ticker FROM theme_tickers`;
  const tickers = tickerRows.map((r) => r.ticker as string);
  if (tickers.length === 0) return [];

  const today = new Date();
  const in14 = new Date(today.getTime() + 14 * 86_400_000);
  const fromDate = today.toISOString().slice(0, 10);
  const toDate = in14.toISOString().slice(0, 10);

  const earnings = await getEarningsCalendar(tickers, fromDate, toDate);

  return earnings.map((e) => {
    const hourPart =
      e.hour === 'bmo' ? '08:00:00' : e.hour === 'amc' ? '16:30:00' : '12:00:00';
    const dt = new Date(`${e.date}T${hourPart}Z`);
    const suffix =
      e.hour === 'bmo' ? ' (Pre-market)' : e.hour === 'amc' ? ' (After-hours)' : '';
    return {
      uid: `earnings-${e.symbol}-${e.date}`,
      title: `[${e.symbol}] Earnings${suffix}`,
      description: [
        `${e.symbol} reports earnings`,
        e.epsEstimate !== null ? `EPS estimate: ${e.epsEstimate}` : '',
        e.revenueEstimate !== null ? `Revenue estimate: ${e.revenueEstimate}` : '',
        '',
        `Dashboard: ${APP_URL}/stocks/${e.symbol}`,
      ]
        .filter(Boolean)
        .join('\n'),
      url: `${APP_URL}/stocks/${e.symbol}`,
      start: dt,
      end: new Date(dt.getTime() + 30 * 60_000),
      isAllDay: false,
    };
  });
}

async function massiveNewsEvents(): Promise<CalendarEvent[]> {
  const rows = await sql`
    SELECT id, headline, source, source_url, published_at, sentiment, score,
           severity, impact, confidence, reasoning, tickers
    FROM scored_news
    WHERE published_at > NOW() - INTERVAL '7 days'
      AND severity >= 8
      AND impact >= 8
      AND confidence >= 0.7
    ORDER BY published_at DESC
    LIMIT 50
  `;

  return rows.map((r) => {
    const sentiment = r.sentiment as 'bullish' | 'bearish' | 'neutral';
    const score = Number(r.score);
    const sentTag = sentiment === 'bullish' ? '↑' : sentiment === 'bearish' ? '↓' : '•';
    const scoreStr = score > 0 ? `+${score}` : String(score);
    const tickers = (r.tickers as string[] | null) ?? [];
    const tickerTag = tickers[0] ? `[${tickers[0]}] ` : '';
    const publishedAt = new Date(r.published_at as string | number | Date);
    const confidence = Number(r.confidence);
    const headline = r.headline as string;
    return {
      uid: `news-${r.id as string}`,
      title: `${tickerTag}${sentTag} ${headline.slice(0, 80)} (${scoreStr})`,
      description: [
        `Score: ${scoreStr} (${sentiment})`,
        `Severity ${Number(r.severity)} · Impact ${Number(r.impact)} · Confidence ${confidence.toFixed(2)}`,
        '',
        r.reasoning as string,
        '',
        `Source: ${r.source as string}`,
        `Article: ${r.source_url as string}`,
        `Dashboard: ${APP_URL}/`,
      ].join('\n'),
      url: r.source_url as string,
      start: publishedAt,
      end: new Date(publishedAt.getTime() + 60 * 60_000),
      isAllDay: false,
    };
  });
}

async function bigThemeSwingEvents(): Promise<CalendarEvent[]> {
  const rows = await sql`
    SELECT
      t.id, t.name, t.slug,
      ts.score AS current_score,
      ah.last_score AS prev_score,
      ah.last_fired_at
    FROM themes t
    JOIN theme_scores ts ON ts.theme_id = t.id
    JOIN alert_history ah ON ah.rule_key = 'score-swing:' || t.id::text
    WHERE ah.last_fired_at > NOW() - INTERVAL '7 days'
      AND ABS(ts.score - COALESCE(ah.last_score, 0)) >= 30
  `;

  return rows.map((r) => {
    const current = Number(r.current_score);
    const prev = r.prev_score === null || r.prev_score === undefined ? 0 : Number(r.prev_score);
    const delta = current - prev;
    const arrow = delta > 0 ? '↑' : '↓';
    const firedAt = new Date(r.last_fired_at as string | number | Date);
    return {
      uid: `swing-${r.id as string}-${firedAt.getTime()}`,
      title: `${arrow} ${r.name as string} ${prev} → ${current} (Δ${delta > 0 ? '+' : ''}${delta})`,
      description: [
        'Theme score swing detected.',
        `Previous: ${prev}`,
        `Current: ${current}`,
        `Delta: ${delta > 0 ? '+' : ''}${delta}`,
        '',
        `Dashboard: ${APP_URL}/index/${r.slug as string}`,
      ].join('\n'),
      url: `${APP_URL}/index/${r.slug as string}`,
      start: firedAt,
      end: new Date(firedAt.getTime() + 30 * 60_000),
      isAllDay: false,
    };
  });
}
