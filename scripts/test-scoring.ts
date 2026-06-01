/**
 * scripts/test-scoring.ts
 *
 * Run the scoring prompt against the 10 cases from docs/03_test_news_set.md
 * and report PASS/PARTIAL/FAIL per the rubric in that doc.
 *
 * Usage:
 *   npx tsx scripts/test-scoring.ts
 *
 * Requires: ANTHROPIC_API_KEY in .env.local
 * Cost: ~$0.005-$0.010 per full run (10 cases × claude-haiku-4-5).
 */

import { config as loadEnv } from 'dotenv';
loadEnv({ path: '.env.local' });

// scoreArticle is imported dynamically inside main() — must happen AFTER
// loadEnv() so the Anthropic SDK client (constructed at module load time)
// sees ANTHROPIC_API_KEY. Static imports are hoisted; dynamic is not.
import type { NewsScore } from '../lib/scoring/index';

// ─────────────────────────────────────────────────────────────────────
// Test cases (hardcoded from docs/03_test_news_set.md for readability)
// ─────────────────────────────────────────────────────────────────────

type Sentiment = NewsScore['sentiment'];
type Horizon = NewsScore['time_horizon'];

interface Expected {
  sentiment: Sentiment | Sentiment[];          // any in array acceptable
  scoreBand: [number, number];
  severityBand?: [number, number];
  impactBand?: [number, number];
  confidence?: { min?: number; max?: number };
  timeHorizon?: Horizon;
  tickerRelevance?: Record<string, [number, number]>;
  keyThemesAny?: string[];                     // any of these substrings should appear
}

interface TestCase {
  name: string;
  article: {
    headline: string;
    source: string;
    publishedAt: string;
    tickers: string[];
    body: string;
  };
  expected: Expected;
}

const TEST_CASES: TestCase[] = [
  {
    name: '1. Clean earnings beat (strong bullish)',
    article: {
      headline: 'NVIDIA Reports Q2 Revenue of $35.1B, Beats Estimates by 8%; Raises Q3 Guidance',
      source: 'Reuters',
      publishedAt: '2026-05-20T20:15:00Z',
      tickers: ['NVDA'],
      body: 'NVIDIA Corp reported Q2 revenue of $35.1 billion, beating Wall Street estimates of $32.5 billion. Data center revenue grew 154% YoY. CFO Colette Kress raised Q3 guidance to $38 billion midpoint, above the $36 billion consensus.',
    },
    expected: {
      sentiment: 'bullish',
      scoreBand: [55, 75],
      severityBand: [7, 9],
      impactBand: [7, 9],
      confidence: { min: 0.85 },
      timeHorizon: 'short',
    },
  },
  {
    name: '2. Earnings miss + guidance cut (strong bearish)',
    article: {
      headline: 'Snap Misses Q1 Revenue, Cuts Full-Year Guidance, Slashing User Growth Outlook',
      source: 'Bloomberg',
      publishedAt: '2026-04-25T20:30:00Z',
      tickers: ['SNAP'],
      body: 'Snap Inc reported Q1 revenue of $1.19B vs. $1.22B expected. The company cut FY2026 guidance to $5.1B from prior $5.4B. CEO Evan Spiegel cited ad market weakness and slower DAU growth.',
    },
    expected: {
      sentiment: 'bearish',
      scoreBand: [-80, -55],
      severityBand: [8, 9],
      impactBand: [8, 9],
      confidence: { min: 0.85 },
    },
  },
  {
    name: '3. Sector-wide macro (low per-ticker relevance)',
    article: {
      headline: 'Fed Holds Rates at 4.25%, Powell Signals September Cut Likely',
      source: 'Wall Street Journal',
      publishedAt: '2026-07-30T18:00:00Z',
      tickers: ['NVDA', 'MSFT', 'GOOGL'],
      body: 'The Federal Reserve held interest rates steady at 4.25-4.50%. Chair Jerome Powell said a September cut "is on the table" if inflation continues to moderate.',
    },
    expected: {
      sentiment: ['bullish', 'neutral'],
      scoreBand: [5, 25],
      severityBand: [6, 7],
      impactBand: [2, 4],
      tickerRelevance: { NVDA: [0.1, 0.3], MSFT: [0.1, 0.3], GOOGL: [0.1, 0.3] },
      keyThemesAny: ['macro', 'rates'],
    },
  },
  {
    name: '4. Rumor (cap confidence)',
    article: {
      headline: 'Sources Say Apple in Early Talks to Acquire Perplexity AI',
      source: 'The Information',
      publishedAt: '2026-05-10T14:00:00Z',
      tickers: ['AAPL'],
      body: 'Apple Inc has held preliminary discussions to acquire Perplexity AI, according to two people familiar with the matter. Terms have not been finalized and the talks could fall apart.',
    },
    expected: {
      sentiment: ['neutral', 'bullish'],
      scoreBand: [5, 25],
      severityBand: [4, 6],
      impactBand: [2, 4],
      confidence: { max: 0.5 },
      keyThemesAny: ['M&A', 'rumor', 'acquisition'],
    },
  },
  {
    name: '5. Major regulatory action (strong bearish)',
    article: {
      headline: 'EU Hits Meta With $1.4B GDPR Fine Over EU-US Data Transfers',
      source: 'Financial Times',
      publishedAt: '2026-03-15T09:00:00Z',
      tickers: ['META'],
      body: 'The European Data Protection Board fined Meta Platforms $1.4 billion for unlawful data transfers to the United States, the largest GDPR penalty ever issued.',
    },
    expected: {
      sentiment: 'bearish',
      scoreBand: [-55, -25],
      severityBand: [8, 9],
      impactBand: [5, 7],
      keyThemesAny: ['regulation', 'legal-risk', 'fine'],
    },
  },
  {
    name: '6. Crypto positive catalyst',
    article: {
      headline: 'BlackRock Bitcoin ETF (IBIT) Logs Record $1.2B Single-Day Inflow',
      source: 'CoinDesk',
      publishedAt: '2026-05-22T22:00:00Z',
      tickers: ['BTC', 'IBIT'],
      body: "BlackRock's iShares Bitcoin Trust saw $1.2 billion in net inflows on Wednesday, the largest single-day total since launch, driving Bitcoin above $112,000.",
    },
    expected: {
      sentiment: 'bullish',
      scoreBand: [50, 70],
      severityBand: [7, 8],
      impactBand: [6, 8],
      timeHorizon: 'short',
      tickerRelevance: { BTC: [0.8, 1.0], IBIT: [1.0, 1.0] },
    },
  },
  {
    name: '7. Neutral product launch',
    article: {
      headline: 'Microsoft Releases Copilot for Excel Update With New Forecasting Features',
      source: 'TechCrunch',
      publishedAt: '2026-05-05T13:00:00Z',
      tickers: ['MSFT'],
      body: 'Microsoft announced an update to Copilot for Excel that adds AI-powered forecasting and scenario modeling features for Microsoft 365 subscribers.',
    },
    expected: {
      sentiment: ['neutral', 'bullish'],
      scoreBand: [5, 20],
      severityBand: [3, 5],
      impactBand: [2, 4],
      keyThemesAny: ['product-launch'],
    },
  },
  {
    name: '8. Leadership departure (medium bearish)',
    article: {
      headline: 'Boeing CFO Brian West Resigns Effective Immediately, No Successor Named',
      source: 'Reuters',
      publishedAt: '2026-06-12T13:30:00Z',
      tickers: ['BA'],
      body: 'Boeing Co announced the immediate resignation of CFO Brian West with no successor named. The company said it would conduct a search and named the corporate controller as interim CFO.',
    },
    expected: {
      sentiment: 'bearish',
      scoreBand: [-55, -25],
      severityBand: [6, 8],
      impactBand: [5, 7],
      confidence: { min: 0.7 },
      keyThemesAny: ['leadership', 'uncertainty'],
    },
  },
  {
    name: '9. Tangential mention (relevance test)',
    article: {
      headline: 'Taiwan Semiconductor Q1 Profit Jumps 60% on AI Chip Demand',
      source: 'Bloomberg',
      publishedAt: '2026-04-17T22:00:00Z',
      tickers: ['AAPL', 'NVDA', 'TSM'],
      body: 'Taiwan Semiconductor Manufacturing reported a 60% jump in Q1 net profit, driven by demand from Apple, Nvidia, and other major chip designers.',
    },
    expected: {
      sentiment: 'bullish',
      scoreBand: [30, 65],
      impactBand: [6, 8],                                                  // for TSM
      tickerRelevance: { TSM: [1.0, 1.0], NVDA: [0.4, 0.6], AAPL: [0.3, 0.5] },
    },
  },
  {
    name: '10. Already priced-in news (low impact)',
    article: {
      headline: 'Tesla Confirms Previously-Announced 15% Workforce Reduction Completed',
      source: 'CNBC',
      publishedAt: '2026-06-30T17:00:00Z',
      tickers: ['TSLA'],
      body: 'Tesla Inc confirmed it has completed the 15% workforce reduction first announced in April. The company said the restructuring is on schedule and remains within previously disclosed cost ranges.',
    },
    expected: {
      sentiment: 'neutral',
      scoreBand: [-10, 10],
      severityBand: [2, 4],
      impactBand: [1, 3],
      keyThemesAny: ['already-priced-in', 'restructuring', 'priced-in'],
    },
  },
];

// ─────────────────────────────────────────────────────────────────────
// Rubric helpers (rubric from docs/03_test_news_set.md §"Scoring evaluation rubric")
// ─────────────────────────────────────────────────────────────────────

type Verdict = 'PASS' | 'PARTIAL' | 'FAIL';

function sentimentVerdict(expected: Sentiment | Sentiment[], actual: Sentiment): Verdict {
  const arr = Array.isArray(expected) ? expected : [expected];
  if (arr.includes(actual)) return 'PASS';
  // "one step off" — neutral vs directional counts as partial
  if (arr.includes('neutral') || actual === 'neutral') return 'PARTIAL';
  // bullish vs bearish — opposite direction
  return 'FAIL';
}

function bandVerdict(band: [number, number], actual: number, partialPad: number): Verdict {
  const [min, max] = band;
  if (actual >= min && actual <= max) return 'PASS';
  if (actual >= min - partialPad && actual <= max + partialPad) return 'PARTIAL';
  return 'FAIL';
}

function plusMinusVerdict(band: [number, number], actual: number, passPad: number, partialPad: number): Verdict {
  const [min, max] = band;
  if (actual >= min - passPad && actual <= max + passPad) return 'PASS';
  if (actual >= min - partialPad && actual <= max + partialPad) return 'PARTIAL';
  return 'FAIL';
}

function confidenceVerdict(constraint: { min?: number; max?: number } | undefined, actual: number): Verdict | null {
  if (!constraint) return null;
  const { min, max } = constraint;
  if (min !== undefined) {
    if (actual >= min) return 'PASS';
    if (actual >= min - 0.15) return 'PARTIAL';
    return 'FAIL';
  }
  if (max !== undefined) {
    if (actual <= max) return 'PASS';
    if (actual <= max + 0.15) return 'PARTIAL';
    return 'FAIL';
  }
  return null;
}

function tickerRelevanceVerdict(
  expected: Record<string, [number, number]> | undefined,
  actual: Record<string, number>
): Verdict | null {
  if (!expected) return null;
  let worst: Verdict = 'PASS';
  for (const [ticker, [min, max]] of Object.entries(expected)) {
    const v = actual[ticker] ?? 0;
    let r: Verdict;
    if (v >= min - 0.2 && v <= max + 0.2) r = 'PASS';
    else if (v >= min - 0.3 && v <= max + 0.3) r = 'PARTIAL';
    else r = 'FAIL';
    if (r === 'FAIL') return 'FAIL';
    if (r === 'PARTIAL') worst = 'PARTIAL';
  }
  return worst;
}

function keyThemesMatch(expected: string[] | undefined, actual: string[]): Verdict | null {
  if (!expected || expected.length === 0) return null;
  const flat = actual.map((t) => t.toLowerCase());
  const hit = expected.some((needle) => flat.some((t) => t.includes(needle.toLowerCase())));
  return hit ? 'PASS' : 'PARTIAL';
}

// ─────────────────────────────────────────────────────────────────────
// Display
// ─────────────────────────────────────────────────────────────────────

const PAD_NAME = 46;
const PAD_SENT_EXP = 18;
const PAD_SENT_ACT = 12;
const PAD_SCORE_EXP = 14;
const PAD_SCORE_ACT = 9;
const PAD_VERDICT = 9;

function pad(s: string, w: number) {
  return s.length >= w ? s.slice(0, w) : s + ' '.repeat(w - s.length);
}

function colourVerdict(v: Verdict): string {
  if (v === 'PASS') return `\x1b[32m${v}\x1b[0m`;
  if (v === 'PARTIAL') return `\x1b[33m${v}\x1b[0m`;
  return `\x1b[31m${v}\x1b[0m`;
}

function expectedSentimentLabel(e: Expected): string {
  return Array.isArray(e.sentiment) ? e.sentiment.join('|') : e.sentiment;
}

// ─────────────────────────────────────────────────────────────────────
// Main
// ─────────────────────────────────────────────────────────────────────

async function main() {
  if (!process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY.includes('placeholder')) {
    console.error('ANTHROPIC_API_KEY missing or placeholder. Set it in .env.local before running.');
    process.exit(1);
  }

  const { scoreArticle } = await import('../lib/scoring/index');

  console.log(`\nRunning ${TEST_CASES.length} scoring tests against claude-haiku-4-5\n`);

  const header =
    pad('case', PAD_NAME) +
    pad('exp sent', PAD_SENT_EXP) +
    pad('act sent', PAD_SENT_ACT) +
    pad('exp score', PAD_SCORE_EXP) +
    pad('act', PAD_SCORE_ACT) +
    pad('sent', PAD_VERDICT) +
    pad('score', PAD_VERDICT) +
    pad('extras', 32);
  console.log(header);
  console.log('-'.repeat(header.length));

  let sentScorePasses = 0;
  let totalCostCents = 0;
  const summary: Array<{ name: string; sentV: Verdict; scoreV: Verdict; extras: string[]; score?: NewsScore }> = [];

  for (const tc of TEST_CASES) {
    let result;
    try {
      result = await scoreArticle(tc.article);
    } catch (err: any) {
      console.log(
        pad(tc.name, PAD_NAME) + `ERROR: ${String(err?.message || err).slice(0, 80)}`
      );
      summary.push({ name: tc.name, sentV: 'FAIL', scoreV: 'FAIL', extras: ['call failed'] });
      continue;
    }
    totalCostCents += result.costCents;
    const s = result.score;

    const sentV = sentimentVerdict(tc.expected.sentiment, s.sentiment);
    const scoreV = bandVerdict(tc.expected.scoreBand, s.score, 15);

    // Extra checks (informational; don't gate the 8/10)
    const extras: string[] = [];
    if (tc.expected.severityBand) {
      const v = plusMinusVerdict(tc.expected.severityBand, s.severity, 1, 2);
      if (v !== 'PASS') extras.push(`sev ${v.toLowerCase()}(${s.severity})`);
    }
    if (tc.expected.impactBand) {
      const v = plusMinusVerdict(tc.expected.impactBand, s.impact, 1, 2);
      if (v !== 'PASS') extras.push(`imp ${v.toLowerCase()}(${s.impact})`);
    }
    const confV = confidenceVerdict(tc.expected.confidence, s.confidence);
    if (confV && confV !== 'PASS') extras.push(`conf ${confV.toLowerCase()}(${s.confidence.toFixed(2)})`);
    const relV = tickerRelevanceVerdict(tc.expected.tickerRelevance, s.ticker_relevance);
    if (relV && relV !== 'PASS') extras.push(`rel ${relV.toLowerCase()}`);
    const themesV = keyThemesMatch(tc.expected.keyThemesAny, s.key_themes);
    if (themesV && themesV !== 'PASS') extras.push(`themes ${themesV.toLowerCase()}`);
    if (tc.expected.timeHorizon && s.time_horizon !== tc.expected.timeHorizon) {
      extras.push(`horiz=${s.time_horizon}`);
    }

    if (sentV === 'PASS' && scoreV === 'PASS') sentScorePasses++;

    const expScoreBand = `${tc.expected.scoreBand[0]}..${tc.expected.scoreBand[1]}`;
    const row =
      pad(tc.name, PAD_NAME) +
      pad(expectedSentimentLabel(tc.expected), PAD_SENT_EXP) +
      pad(s.sentiment, PAD_SENT_ACT) +
      pad(expScoreBand, PAD_SCORE_EXP) +
      pad(String(s.score), PAD_SCORE_ACT) +
      pad(colourVerdict(sentV), PAD_VERDICT + 9) +
      pad(colourVerdict(scoreV), PAD_VERDICT + 9) +
      (extras.length ? extras.join(', ') : '');
    console.log(row);
    summary.push({ name: tc.name, sentV, scoreV, extras, score: s });
  }

  console.log('\n' + '='.repeat(60));
  console.log(`PASS (sentiment + score):  ${sentScorePasses}/${TEST_CASES.length}`);
  console.log(`Total LLM cost:            ${totalCostCents.toFixed(3)} cents`);
  console.log(`Pass criteria (doc):       >= 8/${TEST_CASES.length}`);
  console.log(sentScorePasses >= 8 ? '\nPROMPT IS GOOD ENOUGH. Ship it.' : '\nNEEDS PROMPT ITERATION. Look at FAIL/PARTIAL rows.');

  // Diagnostics: full NewsScore for any case that didn't fully PASS sentiment + score
  const nonPass = summary.filter((r) => r.sentV !== 'PASS' || r.scoreV !== 'PASS' || r.extras.length > 0);
  if (nonPass.length > 0) {
    console.log('\n' + '='.repeat(60));
    console.log('FULL NewsScore DUMPS (cases not fully PASS)');
    console.log('='.repeat(60));
    for (const r of nonPass) {
      console.log(`\n--- ${r.name} ---`);
      console.log(`sentV=${r.sentV}  scoreV=${r.scoreV}  extras=[${r.extras.join(', ')}]`);
      console.log(JSON.stringify(r.score, null, 2));
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
