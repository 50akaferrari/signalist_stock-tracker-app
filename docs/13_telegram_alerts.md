# Telegram Alerts — Spec

The first piece of the operational layer. Turns "dashboard you check" into "system that notifies you."

---

## v1 scope — keep it simple

**Two hardcoded alert rules** for v1. Configurable via Settings UI in v1.1.

1. **Score swing alert** — Theme score moves more than ±20 in 1 hour
2. **Major news alert** — Any single news item with `severity ≥ 8 AND impact ≥ 7 AND confidence ≥ 0.7`

Both go to Telegram. Email + WhatsApp in later versions.

**Cooldown:** 30 minutes per rule per theme (prevents spam during big news days).

**Quiet hours:** none for v1. Add Do Not Disturb config in v1.1.

---

## File layout

```
lib/alerts/
  telegram.ts       ← NEW. sendTelegramMessage(text)
  rules.ts          ← NEW. evaluateAlertRules() — returns alerts to fire

lib/inngest/functions/
  alert-check.ts    ← NEW. Cron every 15 min. Runs rules. Sends alerts.

db/queries.ts       ← extend with alert-history queries
```

---

## `lib/alerts/telegram.ts`

```ts
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN ?? "";
const CHAT_ID = process.env.TELEGRAM_CHAT_ID ?? "";

export async function sendTelegramMessage(text: string): Promise<{
  ok: boolean;
  error?: string;
}> {
  if (!BOT_TOKEN || !CHAT_ID) {
    return { ok: false, error: "Telegram credentials missing" };
  }

  try {
    const res = await fetch(
      `https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: CHAT_ID,
          text,
          parse_mode: "HTML",
          disable_web_page_preview: false,
        }),
      }
    );

    if (!res.ok) {
      const body = await res.text();
      return { ok: false, error: `Telegram ${res.status}: ${body.slice(0, 200)}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}
```

---

## `lib/alerts/rules.ts`

```ts
import { sql } from "@/db/queries"; // assumes we export the sql client
import { scoreLabel } from "@/lib/scoring";

const SCORE_SWING_THRESHOLD = 20;
const MAJOR_NEWS_SEVERITY = 8;
const MAJOR_NEWS_IMPACT = 7;
const MAJOR_NEWS_CONFIDENCE = 0.7;
const COOLDOWN_MINUTES = 30;

export interface AlertToFire {
  ruleKey: string;          // 'score-swing:defense' or 'major-news:<news_id>'
  themeId?: string;
  newsId?: string;
  text: string;             // HTML-formatted Telegram message
}

export async function evaluateAlertRules(): Promise<AlertToFire[]> {
  const alerts: AlertToFire[] = [];
  alerts.push(...(await evaluateScoreSwings()));
  alerts.push(...(await evaluateMajorNews()));
  return alerts;
}

async function evaluateScoreSwings(): Promise<AlertToFire[]> {
  // Compare current theme_scores to where they were ~1h ago.
  // Strategy: keep a small history table OR just look at last_fired_at + score deltas
  // For v1 simplicity: read theme_scores, compare to last_fired_at score (cached in alert_history).
  // If no prior fire, fire on absolute |score| > 50 instead.

  const rows = await sql`
    SELECT
      t.id AS theme_id,
      t.name,
      ts.score,
      ts.computed_at,
      ah.last_score,
      ah.last_fired_at
    FROM themes t
    JOIN theme_scores ts ON ts.theme_id = t.id
    LEFT JOIN alert_history ah
      ON ah.rule_key = 'score-swing:' || t.id::text
    WHERE ts.score IS NOT NULL
  `;

  const out: AlertToFire[] = [];
  const now = new Date();
  for (const r of rows) {
    const ruleKey = `score-swing:${r.theme_id}`;
    const cooldownActive =
      r.last_fired_at &&
      (now.getTime() - new Date(r.last_fired_at).getTime()) / 60_000 < COOLDOWN_MINUTES;
    if (cooldownActive) continue;

    if (r.last_score === null) {
      // No history — fire only on first time if score is materially extreme
      if (Math.abs(r.score) >= 50) {
        out.push({
          ruleKey,
          themeId: r.theme_id,
          text: formatScoreFirstSeenAlert(r.name, r.score),
        });
      }
      continue;
    }

    const delta = r.score - r.last_score;
    if (Math.abs(delta) >= SCORE_SWING_THRESHOLD) {
      out.push({
        ruleKey,
        themeId: r.theme_id,
        text: formatScoreSwingAlert(r.name, r.last_score, r.score),
      });
    }
  }
  return out;
}

async function evaluateMajorNews(): Promise<AlertToFire[]> {
  // Find news scored in last 15 min that meet major thresholds and haven't fired
  const rows = await sql`
    SELECT s.*
    FROM scored_news s
    LEFT JOIN alert_history ah
      ON ah.rule_key = 'major-news:' || s.id::text
    WHERE s.scored_at > NOW() - INTERVAL '20 minutes'
      AND s.severity >= ${MAJOR_NEWS_SEVERITY}
      AND s.impact >= ${MAJOR_NEWS_IMPACT}
      AND s.confidence >= ${MAJOR_NEWS_CONFIDENCE}
      AND ah.last_fired_at IS NULL
  `;

  return rows.map((r) => ({
    ruleKey: `major-news:${r.id}`,
    newsId: r.id,
    text: formatMajorNewsAlert(r),
  }));
}

function formatScoreSwingAlert(name: string, prev: number, curr: number): string {
  const delta = curr - prev;
  const sign = delta > 0 ? "🟢 ↑" : "🔴 ↓";
  const { label } = scoreLabel(curr);
  return `${sign} <b>${name}</b> ${prev} → ${curr} (${label})\n<i>Score moved ${delta > 0 ? '+' : ''}${delta} in the last hour.</i>`;
}

function formatScoreFirstSeenAlert(name: string, score: number): string {
  const dot = score > 0 ? "🟢" : "🔴";
  const { label } = scoreLabel(score);
  return `${dot} <b>${name}</b> opened at ${score > 0 ? '+' : ''}${score} (${label})`;
}

function formatMajorNewsAlert(news: any): string {
  const dot = news.sentiment === "bullish" ? "🟢" : news.sentiment === "bearish" ? "🔴" : "🟡";
  const score = news.score > 0 ? `+${news.score}` : String(news.score);
  return [
    `${dot} <b>${escapeHtml(news.headline)}</b>`,
    `Score: ${score}  ·  Severity ${news.severity}  ·  Impact ${news.impact}  ·  Conf ${news.confidence.toFixed(2)}`,
    `<i>${escapeHtml(news.reasoning)}</i>`,
    `<a href="${escapeHtml(news.source_url)}">${escapeHtml(news.source)}</a>`,
  ].join("\n");
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}
```

---

## New Postgres table — `alert_history`

Needed to track cooldowns and prevent duplicate fires. Add to schema migration:

```sql
CREATE TABLE IF NOT EXISTS alert_history (
  rule_key       TEXT PRIMARY KEY,           -- e.g., 'score-swing:<uuid>' or 'major-news:<uuid>'
  last_score     SMALLINT,                   -- for score-swing rules, the score we last fired at
  last_fired_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_alert_history_fired ON alert_history(last_fired_at DESC);
```

Create migration: `docs/14_alert_history_migration.sql` with the above + idempotency.

---

## `lib/inngest/functions/alert-check.ts`

```ts
import { inngest } from "@/lib/inngest/client";
import { evaluateAlertRules } from "@/lib/alerts/rules";
import { sendTelegramMessage } from "@/lib/alerts/telegram";
import { sql } from "@/db/queries";

export const alertCheck = inngest.createFunction(
  { id: "alert-check", retries: 1 },
  [
    { cron: "*/15 * * * *" },          // every 15 minutes
    { event: "manual/alert-check" },
  ],
  async ({ step }) => {
    const alerts = await step.run("evaluate-rules", () => evaluateAlertRules());

    if (alerts.length === 0) {
      return { fired: 0, skipped: "no alerts" };
    }

    // Send each + record fire time
    const results = await step.run("send-and-record", async () => {
      const out: Array<{ ruleKey: string; ok: boolean; error?: string }> = [];
      for (const alert of alerts) {
        const send = await sendTelegramMessage(alert.text);
        if (send.ok) {
          // For score-swing, we record the score we fired at, so next time we compare to it
          const score =
            alert.themeId
              ? (await sql`SELECT score FROM theme_scores WHERE theme_id = ${alert.themeId}`)[0]?.score
              : null;
          await sql`
            INSERT INTO alert_history (rule_key, last_score, last_fired_at)
            VALUES (${alert.ruleKey}, ${score}, NOW())
            ON CONFLICT (rule_key) DO UPDATE
              SET last_score = EXCLUDED.last_score,
                  last_fired_at = NOW()
          `;
        }
        out.push({ ruleKey: alert.ruleKey, ok: send.ok, error: send.error });
      }
      return out;
    });

    return {
      fired: results.filter((r) => r.ok).length,
      failed: results.filter((r) => !r.ok).length,
      details: results,
    };
  }
);
```

Register in `lib/inngest/functions.ts` + `app/api/inngest/route.ts`.

---

## Example Telegram messages user will see

**Score swing:**
```
🟢 ↑ Defense +36 → +58 (Bullish)
Score moved +22 in the last hour.
```

**Major news:**
```
🔴 EU Hits Meta With $1.4B GDPR Fine Over EU-US Data Transfers
Score: -55  ·  Severity 8  ·  Impact 7  ·  Conf 0.95
Record GDPR fine signals escalating EU regulatory pressure on Meta...
Financial Times
```

---

## What we're NOT doing in v1

- ❌ Email alerts (Nodemailer wiring) — v1.1
- ❌ WhatsApp via Twilio — v1.2
- ❌ Settings UI for alert rules — v1.1
- ❌ Quiet hours / DND — v1.1
- ❌ Custom rule conditions via UI (the JSONB schema supports it, UI doesn't) — v1.1
- ❌ Daily morning digest — separate Gemini brief task

---

## Testing plan

1. Apply the new `alert_history` table migration
2. Hit `manual/alert-check` from Inngest UI
3. Should NOT fire on first run (no swings yet, score history empty)
4. Manually `INSERT INTO alert_history` with a fake `last_score` 30 points off current
5. Re-fire `manual/alert-check`
6. Should receive a Telegram message on your phone
