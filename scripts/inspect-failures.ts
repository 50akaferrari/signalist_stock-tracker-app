import { config } from 'dotenv';
config({ path: '.env.local' });
import { neon } from '@neondatabase/serverless';
async function main() {
  const sql = neon(process.env.DATABASE_URL!);
  const rows = await sql`SELECT headline, source, reasoning, llm_model, scored_at FROM scored_news WHERE 'scoring-failed' = ANY(key_themes) ORDER BY scored_at DESC`;
  console.log(`${rows.length} failure rows:\n`);
  for (const r of rows) console.log(JSON.stringify(r, null, 2));
}
main();
