import { inngest } from '@/lib/inngest/client';
import { sql, bumpBriefCost } from '@/db/queries';
import { scoreLabel } from '@/lib/scoring';

interface ThemeForBrief {
  name: string;
  score: number;
  label: string;
}

interface NewsForBrief {
  ticker: string;
  headline: string;
  score: number;
  reasoning: string;
}

export const generateDailyBrief = inngest.createFunction(
  {
    id: 'generate-daily-brief',
    triggers: [{ cron: '0 11 * * *' }, { event: 'manual/generate-daily-brief' }],
  },
  async ({ step }) => {
    const themes = await step.run('fetch-themes', async () => {
      const rows = await sql`
        SELECT t.name, ts.score
        FROM themes t
        JOIN theme_scores ts ON ts.theme_id = t.id
        WHERE ts.score IS NOT NULL
        ORDER BY ABS(ts.score) DESC
      `;
      return rows.map((r) => {
        const score = Number(r.score);
        return {
          name: r.name as string,
          score,
          label: scoreLabel(score).label,
        } as ThemeForBrief;
      });
    });

    if (themes.length === 0) {
      return { skipped: 'no scored themes yet' };
    }

    const news = await step.run('fetch-news', async () => {
      const rows = await sql`
        SELECT s.tickers[1] AS ticker, s.headline, s.score, s.reasoning
        FROM scored_news s
        WHERE s.scored_at > NOW() - INTERVAL '24 hours'
          AND s.confidence >= 0.7
        ORDER BY (s.severity * s.impact * s.confidence) DESC
        LIMIT 10
      `;
      return rows.map((r) => ({
        ticker: (r.ticker as string) ?? '',
        headline: r.headline as string,
        score: Number(r.score),
        reasoning: r.reasoning as string,
      })) as NewsForBrief[];
    });

    const prompt = buildBriefPrompt(themes, news);

    const response = await step.ai.infer('gemini-brief', {
      model: step.ai.models.gemini({ model: 'gemini-2.5-flash' }),
      body: {
        contents: [
          {
            role: 'user',
            parts: [{ text: prompt }],
          },
        ],
      },
    });

    const briefText = extractGeminiText(response);

    await step.run('log-brief-cost', () => bumpBriefCost(0));

    await step.run('save-brief', async () => {
      await sql`
        INSERT INTO daily_briefs (brief_date, brief_text, model_used, themes_snapshot, news_snapshot)
        VALUES (
          CURRENT_DATE,
          ${briefText},
          'gemini-2.5-flash',
          ${JSON.stringify(themes)}::jsonb,
          ${JSON.stringify(news)}::jsonb
        )
        ON CONFLICT (brief_date) DO UPDATE SET
          brief_text = EXCLUDED.brief_text,
          generated_at = NOW(),
          model_used = EXCLUDED.model_used,
          themes_snapshot = EXCLUDED.themes_snapshot,
          news_snapshot = EXCLUDED.news_snapshot
      `;
    });

    return {
      ok: true,
      briefText,
      themes: themes.length,
      news: news.length,
    };
  }
);

function buildBriefPrompt(themes: ThemeForBrief[], news: NewsForBrief[]): string {
  return `You are a buy-side market analyst writing a pre-market briefing for an active investor's personal dashboard.

REQUIREMENTS
- 4 to 5 sentences total. No bullets, no headers, no markdown.
- Sentence 1: Lead with the theme that has the highest ABSOLUTE score. Include the score number explicitly (e.g., "Defense leads at +37").
- Sentence 2-3: Explain the drivers using specific tickers and catalysts from the news items. Cite at least 3 different tickers across these sentences.
- Sentence 4: Mention the weakest / most negative theme, with score.
- Sentence 5 (optional): Note what's worth watching next.
- Cover AT LEAST 4 different themes across the brief. If multiple themes are tied at the top, mention both.
- Plain English. Avoid: "outsized", "tailwinds", "headwinds", "robust", "looking to", "set to", "exceptional", "notably", "reflecting momentum".

NUMBERS RULE — CRITICAL
- You may ONLY cite numbers that appear in the INPUTS section below:
  - Theme scores (from the "Themes" array — e.g., +37, -14)
  - Numbers explicitly stated inside the news "reasoning" or "headline" text
- DO NOT invent or extrapolate: no market caps, valuations, percentages, revenue figures, contract sizes, or price levels unless they appear verbatim in the input.
- If you cannot find a specific number to cite for a claim, describe the situation qualitatively instead (e.g., "strong revenue growth" not "755% revenue surge").

INPUTS

Themes (sorted by absolute score, descending):
${JSON.stringify(themes, null, 2)}

Top contributing news (sorted by severity × impact × confidence, descending):
${JSON.stringify(news, null, 2)}

OUTPUT
Plain text. 4 to 5 sentences. Direct. Only numbers that exist in the inputs.`;
}

function extractGeminiText(response: unknown): string {
  const r = response as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = r?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (typeof text !== 'string' || text.trim().length === 0) {
    throw new Error('Gemini returned no text');
  }
  return text.trim();
}
