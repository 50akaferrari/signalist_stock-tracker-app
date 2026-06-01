import { config as loadEnv } from 'dotenv';
import { neon } from '@neondatabase/serverless';

loadEnv({ path: '.env.local' });

async function main() {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) {
    console.error('No DATABASE_URL in .env.local');
    process.exit(1);
  }
  const sql = neon(url);

  console.log('[1/2] CREATE INDEX idx_scored_news_scored_at ...');
  await sql`CREATE INDEX IF NOT EXISTS idx_scored_news_scored_at ON scored_news(scored_at DESC)`;
  console.log('ok');

  console.log('[2/2] CREATE INDEX idx_alert_history_fired ...');
  await sql`CREATE INDEX IF NOT EXISTS idx_alert_history_fired ON alert_history(last_fired_at DESC)`;
  console.log('ok');

  console.log('\nVerify — indexes on scored_news + alert_history:');
  const rows = await sql`
    SELECT indexname, tablename
    FROM pg_indexes
    WHERE tablename IN ('scored_news', 'alert_history')
    ORDER BY tablename, indexname
  `;
  for (const r of rows) console.log(`  ${r.tablename}.${r.indexname}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
