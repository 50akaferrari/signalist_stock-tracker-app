# UI Spec — Per-Index Detail Page

Route: `/index/[slug]`. Drill-down when a user clicks a theme card on the home dashboard.

---

## Layout (desktop, scrollable)

```
┌────────────────────────────────────────────────────────────────────────┐
│  ← Back to dashboard                                  Last updated 10:05│
├────────────────────────────────────────────────────────────────────────┤
│                                                                        │
│  DEFENSE                                                               │
│                                                                        │
│  +36   Bullish                                                         │
│  Strong defense catalysts across RTX and LMT...                        │ ← later: AI brief from Gemini
│                                                                        │
│  Coverage: 4 of 5 tickers (80%) · 10 scored articles last 72h         │
│                                                                        │
├────────────────────────────────────────────────────────────────────────┤
│  Per-ticker breakdown                                                  │
│  ───────────────────                                                   │
│  ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐ ┌─────────┐         │
│  │ RTX     │ │ LMT     │ │ NOC     │ │ GD      │ │ BA      │         │
│  │ +52     │ │ +44     │ │ +28     │ │ +12     │ │ —       │         │
│  │ 4 news  │ │ 3 news  │ │ 2 news  │ │ 2 news  │ │ no news │         │
│  └─────────┘ └─────────┘ └─────────┘ └─────────┘ └─────────┘         │
│                                                                        │
├────────────────────────────────────────────────────────────────────────┤
│  Top news                                                              │
│  ────────                                                              │
│                                                                        │
│  ● LMT, RTX Win Big US Defense Contracts Worth $40B  +65  Bullish     │
│    Reuters · 2 hours ago · severity 8 · impact 8 · conf 0.95           │
│    "Major contract wins signal sustained DoD spending..."              │
│                                                                        │
│  ● Boeing Hits a Key Milestone. The Stock Is Up.  +42  Bullish        │
│    Barrons · 5 hours ago · severity 6 · impact 7 · conf 0.85           │
│    "Boeing's defense unit hits production milestone..."                │
│                                                                        │
│  ● U.S. Scores Major Rare Earth Win With Greenland Deal  +35  Bullish │
│    Bloomberg · 6 hours ago · severity 7 · impact 5 · conf 0.80         │
│    "Securing rare earth supply chain reduces defense risk..."          │
│                                                                        │
│  [... 7 more ...]                                                      │
│                                                                        │
└────────────────────────────────────────────────────────────────────────┘
```

---

## Component breakdown

### Page header

- Back link to `/`
- Theme name (uppercase, large)
- Big score number with color (use `scoreLabel()`)
- Label
- Brief text (static for now — top contributing themes from key_themes)
- Coverage line: "4 of 5 tickers (80%) · 10 scored articles last 72h"

### `TickerPill` (new component)

**File:** `components/TickerPill.tsx`

```ts
interface TickerPillProps {
  ticker: string;
  score: number | null;
  newsCount: number;
}
```

Visual: small card, monospace ticker symbol, score, "N news" or "no news" subtle.

### `NewsRow` (new component)

**File:** `components/NewsRow.tsx`

```ts
interface NewsRowProps {
  id: string;
  headline: string;
  sentiment: "bullish" | "bearish" | "neutral";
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
```

Visual: sentiment dot left, headline (clickable → opens source_url in new tab), score + label inline, second line with meta (source · time ago · severity · impact · conf), third line with reasoning in muted text, optional theme chips.

---

## Page implementation

**File:** `app/(root)/index/[slug]/page.tsx`

```ts
import { notFound } from "next/navigation";
import { getThemeBySlug, getThemeFullDetail } from "@/db/queries";
import { TickerPill } from "@/components/TickerPill";
import { NewsRow } from "@/components/NewsRow";
import { scoreLabel } from "@/lib/scoring";

export const dynamic = "force-dynamic";

export default async function IndexDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const detail = await getThemeFullDetail(slug);
  if (!detail) notFound();

  const { theme, score, tickers, topNews, totalScoredLast72h } = detail;
  const { label, color } = scoreLabel(score);

  return (
    <main className="container mx-auto py-8 space-y-8 max-w-5xl">
      <div className="flex items-center justify-between">
        <Link href="/" className="text-sm text-muted-foreground hover:text-foreground">
          ← Back to dashboard
        </Link>
        <LastUpdatedBadge ts={detail.computedAt} />
      </div>

      <header className="space-y-4">
        <p className="text-sm uppercase tracking-wider text-muted-foreground">
          {theme.name}
        </p>
        <div className="flex items-baseline gap-4">
          <span className={cn("text-6xl font-bold", scoreColorClass(score))}>
            {score === null ? "—" : (score > 0 ? `+${score}` : score)}
          </span>
          <span className="text-2xl text-muted-foreground">{label}</span>
        </div>
        {theme.description && (
          <p className="text-sm text-muted-foreground max-w-prose">
            {theme.description}
          </p>
        )}
        <p className="text-sm text-muted-foreground">
          Coverage: {tickers.filter((t) => t.score !== null).length} of {tickers.length} tickers (
          {Math.round((tickers.filter((t) => t.score !== null).length / tickers.length) * 100)}%) ·{" "}
          {totalScoredLast72h} scored articles last 72h
        </p>
      </header>

      <section>
        <h2 className="text-lg font-semibold mb-4">Per-ticker breakdown</h2>
        <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-3">
          {tickers.map((t) => (
            <TickerPill key={t.ticker} ticker={t.ticker} score={t.score} newsCount={t.newsCount} />
          ))}
        </div>
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-4">Top news</h2>
        <div className="space-y-4">
          {topNews.map((n) => (
            <NewsRow key={n.id} {...n} />
          ))}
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
export interface ThemeDetail {
  theme: {
    id: string;
    name: string;
    slug: string;
    description: string | null;
  };
  score: number | null;
  coverage: number;
  computedAt: Date | null;
  totalScoredLast72h: number;
  tickers: Array<{
    ticker: string;
    score: number | null;
    newsCount: number;
  }>;
  topNews: Array<{
    id: string;
    headline: string;
    sentiment: "bullish" | "bearish" | "neutral";
    score: number;
    severity: number;
    impact: number;
    confidence: number;
    source: string;
    source_url: string;
    published_at: Date;
    reasoning: string;
    key_themes: string[];
  }>;
}

export async function getThemeFullDetail(slug: string): Promise<ThemeDetail | null> {
  // 1. Get the theme row + score
  const themeRows = await sql`
    SELECT t.id, t.name, t.slug, t.description,
           ts.score, ts.coverage, ts.computed_at, ts.top_news_ids
    FROM themes t
    LEFT JOIN theme_scores ts ON ts.theme_id = t.id
    WHERE t.slug = ${slug}
    LIMIT 1
  `;
  if (themeRows.length === 0) return null;
  const t = themeRows[0];

  // 2. Per-ticker breakdown — use the aggregation function in the app layer
  const memberships = await sql`
    SELECT ticker, weight FROM theme_tickers WHERE theme_id = ${t.id}
  `;

  // For each ticker, fetch its recent scored news and aggregate
  const tickerResults = await Promise.all(
    memberships.map(async (m) => {
      const items = await getRecentScoredNewsForTicker(m.ticker);
      const { aggregateTickerScore } = await import("@/lib/scoring");
      const { score, newsCount } = aggregateTickerScore(m.ticker, items);
      return { ticker: m.ticker, score, newsCount };
    })
  );

  // 3. Top news — resolve top_news_ids in order
  const topNewsIds: string[] = t.top_news_ids ?? [];
  const topNewsRows = topNewsIds.length === 0
    ? []
    : await sql`
        SELECT id, headline, sentiment, score, severity, impact, confidence,
               source, source_url, published_at, reasoning, key_themes,
               array_position(${topNewsIds}::uuid[], id) AS rank
        FROM scored_news
        WHERE id = ANY(${topNewsIds}::uuid[])
        ORDER BY rank
      `;

  // 4. Total scored articles last 72h for this theme's tickers
  const tickerList = memberships.map((m) => m.ticker);
  const totalRows = await sql`
    SELECT COUNT(DISTINCT id)::int AS n
    FROM scored_news
    WHERE tickers && ${tickerList}::text[]
      AND published_at > NOW() - INTERVAL '72 hours'
      AND confidence >= 0.3
  `;

  return {
    theme: { id: t.id, name: t.name, slug: t.slug, description: t.description },
    score: t.score,
    coverage: t.coverage ?? 0,
    computedAt: t.computed_at,
    totalScoredLast72h: Number(totalRows[0].n),
    tickers: tickerResults,
    topNews: topNewsRows.map((r) => ({
      id: r.id,
      headline: r.headline,
      sentiment: r.sentiment,
      score: r.score,
      severity: r.severity,
      impact: r.impact,
      confidence: r.confidence,
      source: r.source,
      source_url: r.source_url,
      published_at: r.published_at,
      reasoning: r.reasoning,
      key_themes: r.key_themes,
    })),
  };
}
```

---

## Styling notes

- Match home dashboard typography
- Header gets a big `text-6xl` score (vs `text-4xl` on cards)
- Ticker pills: small, compact, monospace font for ticker symbol
- News rows: full width, generous vertical spacing, source links are external (`target="_blank" rel="noopener"`)
- Mobile: ticker grid reduces to 2 columns, news stays full width

---

## What NOT to do in v1

- ❌ Charts / price gauges / sparklines
- ❌ AI-written brief (placeholder text for now)
- ❌ Inline edit theme tickers (Settings page handles that)
- ❌ Per-news AI commentary expansion
- ❌ "Mark as read" / hide individual articles

Iterate after we see it.
