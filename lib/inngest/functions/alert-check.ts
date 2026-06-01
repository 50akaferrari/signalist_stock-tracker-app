import { inngest } from '@/lib/inngest/client';
import { evaluateAlertRules } from '@/lib/alerts/rules';
import { sendTelegramMessage } from '@/lib/alerts/telegram';
import { sql } from '@/db/queries';

export const alertCheck = inngest.createFunction(
  { id: 'alert-check', retries: 1, triggers: [{ cron: '*/15 * * * *' }, { event: 'manual/alert-check' }] },
  async ({ step }) => {
    const alerts = await step.run('evaluate-rules', () => evaluateAlertRules());

    if (alerts.length === 0) {
      return { fired: 0, skipped: 'no alerts' };
    }

    const results = await step.run('send-and-record', async () => {
      const out: Array<{ ruleKey: string; ok: boolean; error?: string }> = [];
      for (const alert of alerts) {
        const send = await sendTelegramMessage(alert.text);
        if (send.ok) {
          const score = alert.themeId
            ? (await sql`SELECT score FROM theme_scores WHERE theme_id = ${alert.themeId}`)[0]?.score ?? null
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
