import { config as loadEnv } from 'dotenv';
import { neon } from '@neondatabase/serverless';

loadEnv({ path: '.env.local' });

function isTransientError(err: unknown): boolean {
  const msg = String(err);
  return (
    msg.includes('fetch failed') ||
    msg.includes('ECONNRESET') ||
    msg.includes('ETIMEDOUT') ||
    msg.includes('UND_ERR_SOCKET') ||
    msg.includes('ConnectTimeoutError')
  );
}

async function withRetry<T>(fn: () => Promise<T>, attempts = 3, baseMs = 200): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (!isTransientError(err) || i === attempts - 1) throw err;
      const delay = baseMs * Math.pow(2, i);
      console.warn(
        `[db] transient error, retry ${i + 1}/${attempts - 1} in ${delay}ms:`,
        String(err).slice(0, 100)
      );
      await new Promise((r) => setTimeout(r, delay));
    }
  }
  throw lastErr;
}

async function main() {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) {
    console.error('No DATABASE_URL in .env.local');
    process.exit(1);
  }
  const sql = neon(url);

  console.log('[1/3] CREATE TABLE daily_briefs ...');
  await withRetry(() => sql`
    CREATE TABLE IF NOT EXISTS daily_briefs (
      id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      brief_date      DATE NOT NULL,
      brief_text      TEXT NOT NULL,
      generated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      model_used      TEXT NOT NULL,
      themes_snapshot JSONB,
      news_snapshot   JSONB
    )
  `);
  console.log('ok');

  console.log('[2/3] CREATE INDEXES ...');
  await withRetry(() => sql`CREATE UNIQUE INDEX IF NOT EXISTS idx_daily_briefs_date ON daily_briefs(brief_date)`);
  await withRetry(() => sql`CREATE INDEX IF NOT EXISTS idx_daily_briefs_generated ON daily_briefs(generated_at DESC)`);
  console.log('ok');

  console.log('[3/3] Verify table via information_schema ...');
  const rows = await withRetry(() => sql`
    SELECT table_name FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'daily_briefs'
  `);
  if (rows.length === 0) {
    console.error('FAIL — daily_briefs not in information_schema');
    process.exit(1);
  }
  const countRows = await withRetry(() => sql`SELECT COUNT(*)::int AS n FROM daily_briefs`);
  console.log(`ok — daily_briefs exists, rows: ${countRows[0].n}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
