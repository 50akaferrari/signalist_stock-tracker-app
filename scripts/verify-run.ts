import { config as loadEnv } from 'dotenv';
loadEnv({ path: '.env.local' });
import { neon } from '@neondatabase/serverless';

const sql = neon(process.env.DATABASE_URL!);

async function main() {
  const totalRows = await sql`SELECT COUNT(*)::int AS n FROM scored_news`;
  console.log('--- scored_news total ---');
  console.log(`rows: ${totalRows[0].n}`);

  console.log('\n--- llm_cost_log (today) ---');
  const cost = await sql`SELECT day, scoring_cents, briefs_cents, call_count, updated_at FROM llm_cost_log WHERE day = CURRENT_DATE`;
  if (cost.length === 0) console.log('(no row yet)');
  else console.log(cost[0]);

  console.log('\n--- top 3 most-recent scored_news ---');
  const rows = await sql`
    SELECT headline, sentiment, score, severity, impact, confidence,
           key_themes, reasoning, llm_cost_cents, scored_at
    FROM scored_news
    ORDER BY scored_at DESC
    LIMIT 3
  `;
  if (rows.length === 0) console.log('(no rows)');
  for (const r of rows) {
    console.log(JSON.stringify({
      headline: r.headline,
      sentiment: r.sentiment,
      score: r.score,
      severity: r.severity,
      impact: r.impact,
      confidence: Number(r.confidence),
      key_themes: r.key_themes,
      reasoning: r.reasoning,
      llm_cost_cents: Number(r.llm_cost_cents),
      scored_at: r.scored_at,
    }, null, 2));
  }

  console.log('\n--- breakdown: by sentiment ---');
  const sentBreakdown = await sql`SELECT sentiment, COUNT(*)::int AS n FROM scored_news GROUP BY sentiment ORDER BY n DESC`;
  for (const r of sentBreakdown) console.log(`${String(r.sentiment).padEnd(10)} ${r.n}`);

  console.log('\n--- failures (key_themes contains scoring-failed) ---');
  const fails = await sql`SELECT COUNT(*)::int AS n FROM scored_news WHERE 'scoring-failed' = ANY(key_themes)`;
  console.log(`failed rows: ${fails[0].n}`);
}

main().catch((err) => { console.error(err); process.exit(1); });
