import { config } from 'dotenv';
config({ path: '.env.local' });
import { neon } from '@neondatabase/serverless';

async function main() {
  const sql = neon(process.env.DATABASE_URL!);
  const rows = await sql`
    SELECT t.name, ts.score, ts.coverage,
           array_length(ts.top_news_ids, 1) AS top_count,
           ts.computed_at
    FROM themes t
    LEFT JOIN theme_scores ts ON ts.theme_id = t.id
    ORDER BY t.name
  `;
  console.log('name             | score | coverage | top_count | computed_at');
  console.log('-'.repeat(85));
  for (const r of rows) {
    const name = String(r.name).padEnd(16);
    const score = r.score === null ? '  -- ' : String(r.score).padStart(5);
    const cov = r.coverage === null ? '  --  ' : Number(r.coverage).toFixed(2).padStart(6);
    const top = r.top_count === null ? ' -- ' : String(r.top_count).padStart(4);
    const at = r.computed_at ? new Date(r.computed_at as any).toISOString() : '(no row)';
    console.log(`${name} | ${score} | ${cov}   | ${top}      | ${at}`);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
