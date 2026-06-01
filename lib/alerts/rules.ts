import { sql } from '@/db/queries';
import { scoreLabel } from '@/lib/scoring';

const SCORE_SWING_THRESHOLD = 20;
const MAJOR_NEWS_SEVERITY = 8;
const MAJOR_NEWS_IMPACT = 7;
const MAJOR_NEWS_CONFIDENCE = 0.7;
const COOLDOWN_MINUTES = 30;

export interface AlertToFire {
  ruleKey: string;
  themeId?: string;
  newsId?: string;
  text: string;
}

interface MajorNewsRow {
  id: string;
  headline: string;
  sentiment: 'bullish' | 'bearish' | 'neutral';
  score: number;
  severity: number;
  impact: number;
  confidence: number;
  source: string;
  source_url: string;
  reasoning: string;
}

export async function evaluateAlertRules(): Promise<AlertToFire[]> {
  const alerts: AlertToFire[] = [];
  alerts.push(...(await evaluateScoreSwings()));
  alerts.push(...(await evaluateMajorNews()));
  return alerts;
}

async function evaluateScoreSwings(): Promise<AlertToFire[]> {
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
    const themeId = r.theme_id as string;
    const name = r.name as string;
    const score = Number(r.score);
    const lastScore = r.last_score === null || r.last_score === undefined ? null : Number(r.last_score);
    const lastFiredAt = r.last_fired_at ? new Date(r.last_fired_at as string | number | Date) : null;
    const ruleKey = `score-swing:${themeId}`;

    const cooldownActive =
      lastFiredAt && (now.getTime() - lastFiredAt.getTime()) / 60_000 < COOLDOWN_MINUTES;
    if (cooldownActive) continue;

    if (lastScore === null) {
      if (Math.abs(score) >= 50) {
        out.push({
          ruleKey,
          themeId,
          text: formatScoreFirstSeenAlert(name, score),
        });
      }
      continue;
    }

    const delta = score - lastScore;
    if (Math.abs(delta) >= SCORE_SWING_THRESHOLD) {
      out.push({
        ruleKey,
        themeId,
        text: formatScoreSwingAlert(name, lastScore, score),
      });
    }
  }
  return out;
}

async function evaluateMajorNews(): Promise<AlertToFire[]> {
  const rows = await sql`
    SELECT s.id, s.headline, s.sentiment, s.score, s.severity, s.impact,
           s.confidence, s.source, s.source_url, s.reasoning
    FROM scored_news s
    LEFT JOIN alert_history ah
      ON ah.rule_key = 'major-news:' || s.id::text
    WHERE s.scored_at > NOW() - INTERVAL '20 minutes'
      AND s.severity >= ${MAJOR_NEWS_SEVERITY}
      AND s.impact >= ${MAJOR_NEWS_IMPACT}
      AND s.confidence >= ${MAJOR_NEWS_CONFIDENCE}
      AND ah.last_fired_at IS NULL
  `;

  return rows.map((r) => {
    const news: MajorNewsRow = {
      id: r.id as string,
      headline: r.headline as string,
      sentiment: r.sentiment as MajorNewsRow['sentiment'],
      score: Number(r.score),
      severity: Number(r.severity),
      impact: Number(r.impact),
      confidence: Number(r.confidence),
      source: r.source as string,
      source_url: r.source_url as string,
      reasoning: r.reasoning as string,
    };
    return {
      ruleKey: `major-news:${news.id}`,
      newsId: news.id,
      text: formatMajorNewsAlert(news),
    };
  });
}

function formatScoreSwingAlert(name: string, prev: number, curr: number): string {
  const delta = curr - prev;
  const sign = delta > 0 ? '🟢 ↑' : '🔴 ↓';
  const { label } = scoreLabel(curr);
  return `${sign} <b>${escapeHtml(name)}</b> ${fmtScore(prev)} → ${fmtScore(curr)} (${label})\n<i>Score moved ${delta > 0 ? '+' : ''}${delta} in the last hour.</i>`;
}

function formatScoreFirstSeenAlert(name: string, score: number): string {
  const dot = score > 0 ? '🟢' : '🔴';
  const { label } = scoreLabel(score);
  return `${dot} <b>${escapeHtml(name)}</b> opened at ${fmtScore(score)} (${label})`;
}

function formatMajorNewsAlert(news: MajorNewsRow): string {
  const dot = news.sentiment === 'bullish' ? '🟢' : news.sentiment === 'bearish' ? '🔴' : '🟡';
  const score = news.score > 0 ? `+${news.score}` : String(news.score);
  return [
    `${dot} <b>${escapeHtml(news.headline)}</b>`,
    `Score: ${score}  ·  Severity ${news.severity}  ·  Impact ${news.impact}  ·  Conf ${news.confidence.toFixed(2)}`,
    `<i>${escapeHtml(news.reasoning)}</i>`,
    `<a href="${escapeHtml(news.source_url)}">${escapeHtml(news.source)}</a>`,
  ].join('\n');
}

function fmtScore(n: number): string {
  return n > 0 ? `+${n}` : String(n);
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
