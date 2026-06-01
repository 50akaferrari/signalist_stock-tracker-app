# Gemini Daily Briefs — Spec

Replace the static homepage briefing with an AI-generated narrative summarizing the current market situation across all themes.

---

## Why Gemini

- Already pre-wired in Signalist's Inngest client (`step.ai.infer()`)
- Free tier covers our use case (1-3 calls per day)
- Quality is fine for narrative summarization at this length

---

## Schema — new `daily_briefs` table

Migration: `docs/16_daily_briefs_migration.sql`

```sql
CREATE TABLE IF NOT EXISTS daily_briefs (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  brief_date    DATE NOT NULL,
  brief_text    TEXT NOT NULL,
  generated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  model_used    TEXT NOT NULL,
  -- Snapshot inputs for debugging
  themes_snapshot JSONB,
  news_snapshot   JSONB
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_daily_briefs_date ON daily_briefs(brief_date);
CREATE INDEX IF NOT EXISTS idx_daily_briefs_generated ON daily_briefs(generated_at DESC);
```

**One row per day.** Re-generation overwrites via UPSERT on `brief_date`.

---

## The Gemini prompt

```
You are a buy-side market analyst writing a 3-4 sentence pre-market briefing
for an active investor's personal dashboard. Use the data provided to write a
narrative that explains what's driving each theme.

RULES
- Maximum 4 sentences. No bullet points, no headers, no markdown.
- Lead with the strongest mover (highest absolute score).
- Mention specific tickers and catalysts from the news items.
- Use plain English, not analyst jargon. No "outsized." No "tailwinds."
- If a theme is Neutral, you can still mention it if it has a notable contributing news item.
- End with a forward-looking note if there's pending news (earnings/regulatory).

INPUTS

Theme scores (sorted by absolute score, descending):
{{themes_json}}

Top 5 contributing news items (severity*impact*confidence, descending):
{{news_json}}

OUTPUT
Plain text. 3-4 sentences. Direct.
```

**Variable shapes:**

```ts
// themes_json
Array<{
  name: string;
  score: number;
  label: string;        // "Bullish" | "Bearish" etc
  top_themes: string[]; // from key_themes of contributing news
}>

// news_json
Array<{
  ticker: string;
  headline: string;
  score: number;
  reasoning: string;    // already 240 char max
}>
```

Both arrays JSON-stringified into the prompt.

---

## `lib/inngest/functions/generate-daily-brief.ts`

```ts
import { inngest } from "@/lib/inngest/client";
import { sql } from "@/db/queries";

export const generateDailyBrief = inngest.createFunction(
  { id: "generate-daily-brief" },
  [
    { cron: "0 11 * * *" },           // 11:00 UTC daily = 7am ET pre-market weekday-agnostic
    { event: "manual/generate-daily-brief" },
  ],
  async ({ step }) => {
    // 1. Fetch theme scores
    const themes = await step.run("fetch-themes", async () => {
      const rows = await sql`
        SELECT t.name, ts.score, ts.computed_at
        FROM themes t
        JOIN theme_scores ts ON ts.theme_id = t.id
        WHERE ts.score IS NOT NULL
        ORDER BY ABS(ts.score) DESC
      `;
      return rows.map((r) => ({
        name: r.name,
        score: r.score,
        label: scoreLabel(r.score).label,
      }));
    });

    if (themes.length === 0) {
      return { skipped: "no scored themes yet" };
    }

    // 2. Fetch top contributing news
    const news = await step.run("fetch-news", async () => {
      const rows = await sql`
        SELECT s.tickers[1] AS ticker, s.headline, s.score, s.reasoning, s.key_themes
        FROM scored_news s
        WHERE s.scored_at > NOW() - INTERVAL '24 hours'
          AND s.confidence >= 0.7
        ORDER BY (s.severity * s.impact * s.confidence) DESC
        LIMIT 5
      `;
      return rows.map((r) => ({
        ticker: r.ticker,
        headline: r.headline,
        score: r.score,
        reasoning: r.reasoning,
      }));
    });

    // 3. Generate brief
    const briefText = await step.ai.infer("gemini-brief", {
      model: { provider: "gemini", model: "gemini-2.5-flash-lite" },
      body: {
        contents: [{
          parts: [{ text: buildBriefPrompt(themes, news) }],
        }],
      },
    }).then((r) => extractGeminiText(r));

    // 4. Persist
    await step.run("save-brief", async () => {
      await sql`
        INSERT INTO daily_briefs (brief_date, brief_text, model_used, themes_snapshot, news_snapshot)
        VALUES (CURRENT_DATE, ${briefText}, 'gemini-2.5-flash-lite', ${JSON.stringify(themes)}::jsonb, ${JSON.stringify(news)}::jsonb)
        ON CONFLICT (brief_date) DO UPDATE
          SET brief_text = EXCLUDED.brief_text,
              generated_at = NOW(),
              themes_snapshot = EXCLUDED.themes_snapshot,
              news_snapshot = EXCLUDED.news_snapshot
      `;
    });

    return { ok: true, brief: briefText, themes: themes.length, news: news.length };
  }
);

function buildBriefPrompt(themes: any[], news: any[]): string {
  return `You are a buy-side market analyst writing a 3-4 sentence pre-market briefing for an active investor's personal dashboard. Use the data provided to write a narrative that explains what's driving each theme.

RULES
- Maximum 4 sentences. No bullet points, no headers, no markdown.
- Lead with the strongest mover (highest absolute score).
- Mention specific tickers and catalysts from the news items.
- Use plain English, not analyst jargon. No "outsized." No "tailwinds."
- If a theme is Neutral, you can still mention it if it has a notable contributing news item.
- End with a forward-looking note if there's pending news (earnings/regulatory).

INPUTS

Theme scores:
${JSON.stringify(themes, null, 2)}

Top contributing news:
${JSON.stringify(news, null, 2)}

OUTPUT
Plain text. 3-4 sentences. Direct.`;
}

function extractGeminiText(response: any): string {
  // Gemini response shape: { candidates: [{ content: { parts: [{ text: "..." }] } }] }
  const text = response?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (typeof text !== "string") {
    throw new Error("Gemini returned no text");
  }
  return text.trim();
}
```

Register in `lib/inngest/functions.ts` + `app/api/inngest/route.ts`.

---

## Update `DailyBriefing` component

**File:** `components/DailyBriefing.tsx`

Currently renders a static template. New version reads from `daily_briefs` table, with the static template as fallback.

```ts
import { sql } from "@/db/queries";

export async function DailyBriefing() {
  const rows = await sql`
    SELECT brief_text, generated_at
    FROM daily_briefs
    WHERE brief_date = CURRENT_DATE
    ORDER BY generated_at DESC
    LIMIT 1
  `;

  const brief = rows[0];

  return (
    <Card>
      <CardHeader>
        <CardTitle>Daily Briefing</CardTitle>
      </CardHeader>
      <CardContent>
        {brief ? (
          <>
            <p className="text-sm leading-relaxed">{brief.brief_text}</p>
            <p className="text-xs text-muted-foreground mt-3">
              Generated {formatRelativeTime(brief.generated_at)}
            </p>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            Awaiting today's brief — generated each morning at pre-market.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
```

**Note:** since this is now a Server Component reading from DB, the home page must include it as a child. Existing wiring should work.

**Remove the static template logic** — props no longer needed.

---

## Update home page to render new DailyBriefing

`app/(root)/page.tsx` — `<DailyBriefing>` is now self-contained (no props). Just render it; remove the `themes` prop.

---

## Testing

1. Run migration: `npx tsx scripts/apply-daily-briefs-migration.ts`
2. Trigger `manual/generate-daily-brief` from Inngest UI
3. Check the run output — should see `briefText` populated
4. Refresh home page — should see the AI-generated brief instead of the static one

---

## Cost

- 1 call per day
- ~2000 token input + ~150 output
- Gemini Flash Lite pricing on free tier: $0
- Even on paid tier: ~$0.001/day = essentially free

---

## v1.1 ideas (don't do now)

- Per-theme daily briefs (one per theme, shown on detail page)
- Brief regeneration on big score swings
- Multi-language support
- Style toggles (analyst / casual / TLDR)
