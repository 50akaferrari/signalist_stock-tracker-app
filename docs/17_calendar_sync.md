# Google Calendar Sync — Spec (.ics subscription)

Last major v1 feature. Makes upcoming earnings + past market-moving events appear in your Google Calendar as a subscribed feed.

---

## How it works (end-user flow)

1. We expose a single endpoint: `GET /api/calendar/[token]/feed.ics`
2. The token is a secret in your `.env.local` (`CALENDAR_FEED_TOKEN`) — random 32-char string
3. In Google Calendar: **Other calendars** → **+** → **From URL** → paste the full URL
4. Google polls the URL ~every 24h and refreshes events
5. Events appear in a separate calendar overlay (can be toggled on/off)

No OAuth. No browser flow. Just a URL you keep secret.

---

## What goes in the feed

| Event type | Window | Filter |
|---|---|---|
| **Earnings dates** | Next 14 days | Finnhub `/calendar/earnings` for our universe of tickers |
| **Massive news** | Past 7 days | `scored_news` where `severity >= 8 AND impact >= 8 AND confidence >= 0.7` |
| **Big theme swings** | Past 7 days | Score moved ≥ 30 points between `last_score` in `alert_history` and current `theme_scores.score` |

Total expected events: 20-40 per refresh. Comfortable.

---

## File layout

```
app/api/calendar/[token]/feed.ics/route.ts   ← serves the .ics
lib/calendar/ics-builder.ts                  ← builds the file from events
lib/calendar/events.ts                       ← assembles the event list
lib/actions/finnhub.actions.ts               ← extend with getEarningsCalendar
```

No new Inngest function needed — the feed is generated on-demand when Google polls it.

---

## `lib/actions/finnhub.actions.ts` — add earnings calendar

Append to existing file:

```ts
export interface EarningsEvent {
  symbol: string;
  date: string;        // YYYY-MM-DD
  hour: "amc" | "bmo" | "" | string;
  epsEstimate: number | null;
  revenueEstimate: number | null;
}

export async function getEarningsCalendar(
  symbols: string[],
  fromDate: string,
  toDate: string
): Promise<EarningsEvent[]> {
  const apiKey = process.env.FINNHUB_API_KEY ?? "";
  if (!apiKey || symbols.length === 0) return [];

  try {
    const url = `https://finnhub.io/api/v1/calendar/earnings?from=${fromDate}&to=${toDate}&token=${apiKey}`;
    const res = await fetch(url, { next: { revalidate: 3600 } }); // 1h cache
    if (!res.ok) return [];

    const data = await res.json() as { earningsCalendar?: any[] };
    const all = data.earningsCalendar ?? [];

    // Filter to our universe
    const symbolSet = new Set(symbols.map((s) => s.toUpperCase()));
    return all
      .filter((e) => symbolSet.has(e.symbol))
      .map((e) => ({
        symbol: e.symbol,
        date: e.date,
        hour: e.hour ?? "",
        epsEstimate: e.epsEstimate ?? null,
        revenueEstimate: e.revenueEstimate ?? null,
      }));
  } catch {
    return [];
  }
}
```

---

## `lib/calendar/events.ts` — assemble events

```ts
import { sql } from "@/db/queries";
import { getEarningsCalendar, type EarningsEvent } from "@/lib/actions/finnhub.actions";

export interface CalendarEvent {
  uid: string;
  title: string;
  description: string;
  url: string;
  start: Date;
  end: Date;
  isAllDay: boolean;
}

const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

export async function assembleCalendarEvents(): Promise<CalendarEvent[]> {
  const events: CalendarEvent[] = [];

  events.push(...(await earningsEvents()));
  events.push(...(await massiveNewsEvents()));
  events.push(...(await bigThemeSwingEvents()));

  return events;
}

async function earningsEvents(): Promise<CalendarEvent[]> {
  // Get our universe of tickers
  const tickerRows = await sql`SELECT DISTINCT ticker FROM theme_tickers`;
  const tickers = tickerRows.map((r) => r.ticker as string);

  const today = new Date();
  const in14 = new Date(today.getTime() + 14 * 86_400_000);
  const fromDate = today.toISOString().slice(0, 10);
  const toDate = in14.toISOString().slice(0, 10);

  const earnings = await getEarningsCalendar(tickers, fromDate, toDate);

  return earnings.map((e) => {
    const dt = new Date(`${e.date}T${e.hour === "bmo" ? "08:00:00" : e.hour === "amc" ? "16:30:00" : "12:00:00"}Z`);
    return {
      uid: `earnings-${e.symbol}-${e.date}`,
      title: `[${e.symbol}] Earnings${e.hour === "bmo" ? " (Pre-market)" : e.hour === "amc" ? " (After-hours)" : ""}`,
      description: [
        `${e.symbol} reports earnings`,
        e.epsEstimate !== null ? `EPS estimate: ${e.epsEstimate}` : "",
        e.revenueEstimate !== null ? `Revenue estimate: ${e.revenueEstimate}` : "",
        ``,
        `Dashboard: ${APP_URL}/stocks/${e.symbol}`,
      ].filter(Boolean).join("\\n"),
      url: `${APP_URL}/stocks/${e.symbol}`,
      start: dt,
      end: new Date(dt.getTime() + 30 * 60_000), // 30 min slot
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
    const sentTag = r.sentiment === "bullish" ? "↑" : r.sentiment === "bearish" ? "↓" : "•";
    const scoreStr = r.score > 0 ? `+${r.score}` : String(r.score);
    const tickerTag = r.tickers[0] ? `[${r.tickers[0]}] ` : "";
    return {
      uid: `news-${r.id}`,
      title: `${tickerTag}${sentTag} ${r.headline.slice(0, 80)} (${scoreStr})`,
      description: [
        `Score: ${scoreStr} (${r.sentiment})`,
        `Severity ${r.severity} · Impact ${r.impact} · Confidence ${r.confidence.toFixed(2)}`,
        ``,
        r.reasoning,
        ``,
        `Source: ${r.source}`,
        `Article: ${r.source_url}`,
        `Dashboard: ${APP_URL}/`,
      ].join("\\n"),
      url: r.source_url,
      start: new Date(r.published_at),
      end: new Date(new Date(r.published_at).getTime() + 60 * 60_000), // 1h slot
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
    const delta = r.current_score - (r.prev_score ?? 0);
    const arrow = delta > 0 ? "↑" : "↓";
    return {
      uid: `swing-${r.id}-${new Date(r.last_fired_at).getTime()}`,
      title: `${arrow} ${r.name} ${r.prev_score} → ${r.current_score} (Δ${delta > 0 ? "+" : ""}${delta})`,
      description: [
        `Theme score swing detected.`,
        `Previous: ${r.prev_score}`,
        `Current: ${r.current_score}`,
        `Delta: ${delta > 0 ? "+" : ""}${delta}`,
        ``,
        `Dashboard: ${APP_URL}/index/${r.slug}`,
      ].join("\\n"),
      url: `${APP_URL}/index/${r.slug}`,
      start: new Date(r.last_fired_at),
      end: new Date(new Date(r.last_fired_at).getTime() + 30 * 60_000),
      isAllDay: false,
    };
  });
}
```

---

## `lib/calendar/ics-builder.ts` — render iCalendar format

```ts
import type { CalendarEvent } from "./events";

function fmtDt(d: Date): string {
  // YYYYMMDDTHHmmssZ
  const pad = (n: number, l = 2) => String(n).padStart(l, "0");
  return (
    d.getUTCFullYear() +
    pad(d.getUTCMonth() + 1) +
    pad(d.getUTCDate()) +
    "T" +
    pad(d.getUTCHours()) +
    pad(d.getUTCMinutes()) +
    pad(d.getUTCSeconds()) +
    "Z"
  );
}

function escape(s: string): string {
  return s
    .replace(/\\\\/g, "\\\\\\\\")
    .replace(/\\n/g, "\\\\n")
    .replace(/,/g, "\\\\,")
    .replace(/;/g, "\\\\;");
}

function fold(line: string): string {
  // iCal lines > 75 octets should be folded with CRLF + space
  if (line.length <= 75) return line;
  const parts: string[] = [];
  for (let i = 0; i < line.length; i += 73) {
    parts.push((i === 0 ? "" : " ") + line.slice(i, i + 73));
  }
  return parts.join("\\r\\n");
}

export function buildIcs(events: CalendarEvent[]): string {
  const now = fmtDt(new Date());
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//News Dashboard//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "X-WR-CALNAME:News Dashboard",
    "X-WR-CALDESC:Earnings + market-moving events",
    "REFRESH-INTERVAL;VALUE=DURATION:PT6H",
    "X-PUBLISHED-TTL:PT6H",
  ];

  for (const e of events) {
    lines.push("BEGIN:VEVENT");
    lines.push(fold(`UID:${e.uid}@news-dashboard`));
    lines.push(`DTSTAMP:${now}`);
    lines.push(`DTSTART:${fmtDt(e.start)}`);
    lines.push(`DTEND:${fmtDt(e.end)}`);
    lines.push(fold(`SUMMARY:${escape(e.title)}`));
    lines.push(fold(`DESCRIPTION:${escape(e.description)}`));
    lines.push(fold(`URL:${escape(e.url)}`));
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return lines.join("\\r\\n");
}
```

---

## Route handler

**File:** `app/api/calendar/[token]/feed.ics/route.ts`

```ts
import { NextRequest, NextResponse } from "next/server";
import { assembleCalendarEvents } from "@/lib/calendar/events";
import { buildIcs } from "@/lib/calendar/ics-builder";

const FEED_TOKEN = process.env.CALENDAR_FEED_TOKEN ?? "";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  if (!FEED_TOKEN) {
    return new NextResponse("Calendar feed not configured", { status: 503 });
  }
  const { token } = await params;
  if (token !== FEED_TOKEN) {
    return new NextResponse("Not found", { status: 404 });
  }

  try {
    const events = await assembleCalendarEvents();
    const ics = buildIcs(events);

    return new NextResponse(ics, {
      status: 200,
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": 'inline; filename="news-dashboard.ics"',
        // Encourage clients to refresh
        "Cache-Control": "public, max-age=1800, s-maxage=1800", // 30 min server cache
      },
    });
  } catch (err) {
    console.error("[calendar] feed error:", err);
    return new NextResponse("Internal error", { status: 500 });
  }
}
```

---

## .env.local addition

```env
CALENDAR_FEED_TOKEN=<random 32-char string — e.g., `openssl rand -hex 16`>
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

---

## User subscription steps

1. Open Google Calendar
2. Left sidebar → **Other calendars** → **+** → **From URL**
3. Paste: `http://localhost:3000/api/calendar/<your-token>/feed.ics`
4. Click **Add calendar**
5. New calendar appears in left sidebar, events overlay onto your main calendar
6. (Once deployed to a real domain, swap localhost for the prod URL)

**Note:** while in local dev, Google can't reach `localhost:3000`. For local testing, use:
- `curl http://localhost:3000/api/calendar/<token>/feed.ics` to verify format
- Once deployed, the subscription works

For full local testing with a real Google Calendar, use a tunnel (ngrok, Cloudflare Tunnel) to expose localhost — optional, not needed for v1 launch.

---

## What we're NOT doing in v1

- ❌ OAuth + writing to user's primary calendar — v1.1
- ❌ Per-event reminders set programmatically — limited by .ics
- ❌ Multiple calendar feeds per user — single feed for v1
- ❌ Filter UI ("only show earnings", "only show news") — v1.1
- ❌ Custom event durations per category — fixed durations for v1

---

## Testing plan

1. Generate token: `openssl rand -hex 16` → paste into `.env.local`
2. Add `NEXT_PUBLIC_APP_URL=http://localhost:3000` to `.env.local`
3. Restart dev server
4. Hit `http://localhost:3000/api/calendar/<token>/feed.ics` in a browser
5. Should download an .ics file
6. Open in a text editor — should see BEGIN:VCALENDAR ... events ... END:VCALENDAR
7. Spot-check: at least one earnings event, at least one massive news event in there
8. (Optional) drag the .ics into Google Calendar to import as a one-time test
