# UI Spec — Home Dashboard

Replaces Signalist's existing `/` page. This is the "I open the app and see everything" view from the original vision.

---

## Layout (desktop, single screen)

```
┌────────────────────────────────────────────────────────────────────────┐
│  News Dashboard                              [Settings]  [Sign out]    │
├────────────────────────────────────────────────────────────────────────┤
│  Daily Briefing                                                        │
│  ──────────────                                                        │
│  Defense is leading the tape at +36 on geopolitical catalysts.         │ ← later: AI-generated
│  Crypto Majors weak (-14) on inflow rotation. AI mixed.                │   from Gemini
│                                                                        │
├────────────────────────────────────────────────────────────────────────┤
│  Themes                                              Last updated 10:05│
│  ───────                                                               │
│  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐                   │
│  │ DEFENSE      │ │ SPACE        │ │ SEMIS        │                   │
│  │ +36          │ │ +31          │ │ +21          │                   │
│  │ BULLISH      │ │ BULLISH      │ │ NEUTRAL      │                   │
│  │ 4/5 covered  │ │ 4/5 covered  │ │ 6/6 covered  │                   │
│  │ ─────        │ │ ─────        │ │ ─────        │                   │
│  │ • RTX wins.. │ │ • RKLB beat..│ │ • NVDA Q2... │                   │
│  │ • LMT ord... │ │ • ASTS contr.│ │ • TSM 60%... │                   │
│  │ • NOC up...  │ │ • LUNR moo.. │ │ • AVGO ...   │                   │
│  └──────────────┘ └──────────────┘ └──────────────┘                   │
│  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐                   │
│  │ RENEWABLES   │ │ AI           │ │ CRYPTO       │                   │
│  │ +13          │ │ +7           │ │ -14          │                   │
│  │ NEUTRAL      │ │ NEUTRAL      │ │ NEUTRAL      │                   │
│  │ 5/5 covered  │ │ 7/7 covered  │ │ 4/5 covered  │                   │
│  │ ─────        │ │ ─────        │ │ ─────        │                   │
│  │ • FSLR up... │ │ • META AI... │ │ • BTC ETF... │                   │
│  │ • ENPH ...   │ │ • GOOGL ...  │ │ • SOL ...    │                   │
│  │ • TSLA ...   │ │ • PLTR ...   │ │ • ETH ...    │                   │
│  └──────────────┘ └──────────────┘ └──────────────┘                   │
└────────────────────────────────────────────────────────────────────────┘
```

Each card is **clickable → navigates to `/index/[slug]`**.

---

## Component breakdown

### `ThemeCard` (most important new component)

**File:** `components/ThemeCard.tsx`

**Props:**
```ts
interface ThemeCardProps {
  name: string;
  slug: string;
  score: number | null;
  coverage: number; // 0..1
  tickerCount: number; // total in theme
  topNews: Array<{
    id: string;
    headline: string;
    sentiment: "bullish" | "bearish" | "neutral";
    score: number;
  }>; // top 3 for the card preview
}
```

**Visual:**

- Theme name uppercase, small caps
- Large score number, color-coded (use `scoreLabel()` from `lib/scoring`)
- Label underneath ("Bullish", "Bearish", "Neutral", etc.)
- Coverage badge: "4/5 covered" or "Awaiting" if null
- 3 news headlines with small sentiment dots before each (green/red/amber)
- Hover state: subtle border/shadow
- Click → `router.push(\`/index/\${slug}\`)`

**Tailwind classes (Shadcn-ish, lean toward Robinhood-clean):**

```tsx
<Card
  className="cursor-pointer transition-all hover:shadow-md hover:border-foreground/30"
  onClick={() => router.push(`/index/${slug}`)}
>
  <CardHeader className="pb-2">
    <p className="text-xs uppercase tracking-wider text-muted-foreground">
      {name}
    </p>
  </CardHeader>
  <CardContent>
    <div className="flex items-baseline gap-3">
      <span className={cn("text-4xl font-bold", scoreColorClass(score))}>
        {score === null ? "—" : (score > 0 ? `+${score}` : score)}
      </span>
      <span className="text-sm text-muted-foreground">{label}</span>
    </div>
    <p className="text-xs text-muted-foreground mt-1">
      {coverage === null ? "Awaiting" : `${Math.round(coverage * tickerCount)}/${tickerCount} covered`}
    </p>
    <Separator className="my-3" />
    <ul className="space-y-2">
      {topNews.map((n) => (
        <li key={n.id} className="flex items-start gap-2 text-sm">
          <span className={cn("h-2 w-2 rounded-full mt-1.5 shrink-0", dotColorClass(n.sentiment))} />
          <span className="truncate">{n.headline}</span>
        </li>
      ))}
    </ul>
  </CardContent>
</Card>
```

### `DailyBriefing`

**File:** `components/DailyBriefing.tsx`

**v1:** plain text placeholder — "Daily briefing coming soon" + maybe show top-moving theme.
**v1.1:** Gemini-generated summary pulled from a daily cron.

For now, **just render the top mover and biggest loser**:

```ts
"Defense is leading the tape at +36. Crypto Majors weakest at -14."
```

Static client-side template from the theme scores. No LLM call yet.

### `LastUpdatedBadge`

Small text in top-right of "Themes" section showing `MAX(theme_scores.computed_at)` in human-friendly time.

---

## Page implementation

**File:** `app/(root)/page.tsx` — **replace existing content**

Server component (Next.js 15 default) for fast initial render. Fetches all 6 themes + their scores + top 3 news per theme in one go:

```ts
// app/(root)/page.tsx
import { listThemesWithScores, getTopNewsForTheme } from "@/db/queries";
import { ThemeCard } from "@/components/ThemeCard";
import { DailyBriefing } from "@/components/DailyBriefing";

export default async function HomePage() {
  const themesWithScores = await listThemesWithScores();
  // returns: Array<{ id, name, slug, score, coverage, tickerCount, top_news_ids }>

  const newsByTheme = await Promise.all(
    themesWithScores.map(async (t) => ({
      themeId: t.id,
      news: await getTopNewsForTheme(t.id, 3),
    }))
  );

  return (
    <main className="container mx-auto py-8 space-y-8">
      <DailyBriefing themes={themesWithScores} />

      <section>
        <div className="flex items-baseline justify-between mb-4">
          <h2 className="text-xl font-semibold">Themes</h2>
          <LastUpdatedBadge ts={themesWithScores[0]?.computed_at} />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {themesWithScores.map((t) => {
            const news = newsByTheme.find((n) => n.themeId === t.id)?.news ?? [];
            return (
              <ThemeCard
                key={t.id}
                name={t.name}
                slug={t.slug}
                score={t.score}
                coverage={t.coverage}
                tickerCount={t.tickerCount}
                topNews={news}
              />
            );
          })}
        </div>
      </section>
    </main>
  );
}
```

---

## Required new DB queries

Add to `db/queries.ts`:

```ts
export interface ThemeWithScore {
  id: string;
  name: string;
  slug: string;
  score: number | null;
  coverage: number;
  tickerCount: number;
  top_news_ids: string[];
  computed_at: Date | null;
}

export async function listThemesWithScores(): Promise<ThemeWithScore[]> {
  // LEFT JOIN themes ↔ theme_scores; count tickers via theme_tickers subquery
  const rows = await sql`
    SELECT
      t.id, t.name, t.slug,
      ts.score, ts.coverage, ts.top_news_ids, ts.computed_at,
      (SELECT COUNT(*) FROM theme_tickers tt WHERE tt.theme_id = t.id) AS ticker_count
    FROM themes t
    LEFT JOIN theme_scores ts ON ts.theme_id = t.id
    ORDER BY ts.score DESC NULLS LAST
  `;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    slug: r.slug,
    score: r.score,
    coverage: r.coverage ?? 0,
    tickerCount: Number(r.ticker_count),
    top_news_ids: r.top_news_ids ?? [],
    computed_at: r.computed_at,
  }));
}

export interface NewsPreview {
  id: string;
  headline: string;
  sentiment: "bullish" | "bearish" | "neutral";
  score: number;
  source: string;
  source_url: string;
  published_at: Date;
}

export async function getTopNewsForTheme(themeId: string, limit: number): Promise<NewsPreview[]> {
  // Use theme_scores.top_news_ids; preserve their order
  const rows = await sql`
    SELECT
      s.id, s.headline, s.sentiment, s.score, s.source, s.source_url, s.published_at,
      array_position(ts.top_news_ids, s.id) AS rank
    FROM theme_scores ts
    JOIN scored_news s ON s.id = ANY(ts.top_news_ids[1:${limit}])
    WHERE ts.theme_id = ${themeId}
    ORDER BY rank
  `;
  return rows.map((r) => ({
    id: r.id,
    headline: r.headline,
    sentiment: r.sentiment,
    score: r.score,
    source: r.source,
    source_url: r.source_url,
    published_at: r.published_at,
  }));
}
```

---

## Styling guidance — "between Signalist and Robinhood"

- Use existing Shadcn components: `Card`, `CardHeader`, `CardContent`, `Separator`, `Badge`
- Color palette from Tailwind: `emerald-500/600/700` for bull, `red-500/600/700` for bear, `amber-500` for neutral, `gray` for null
- Stick to Signalist's existing typography (Geist Sans most likely)
- Cards have subtle hover: `hover:shadow-md hover:border-foreground/30`
- Don't over-style — Robinhood is clean and uncluttered, mirror that

---

## What to keep + what to remove

**Keep:**
- Signalist's auth wrapper (the page is auth-gated via the route group)
- Signalist's nav/header (if it has one)
- `/stocks/[symbol]` route — useful for drill-downs from index detail pages later

**Remove from existing `/` page:**
- Whatever Signalist defaults show (probably a watchlist or empty state)

**Save before replacing:** Claude Code should `git mv app/(root)/page.tsx app/(root)/_legacy-home.tsx.bak` (or just `git diff` before overwriting) so we can pull it back if useful.

---

## v1 scope cuts

**NOT in this page yet:**

- Per-index gauges (just numbers + label)
- Charts / sparklines
- Search / filter
- Multi-time-range views
- AI-written briefing (Gemini comes later)

Keep it minimal. Get something on screen. Iterate.
