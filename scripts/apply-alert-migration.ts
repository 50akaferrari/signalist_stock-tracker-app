import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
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
    console.error('No DATABASE_URL or POSTGRES_URL in .env.local');
    process.exit(1);
  }

  const migrationPath = resolve('docs/14_alert_history_migration.sql');
  const raw = readFileSync(migrationPath, 'utf8');
  console.log(`Reading migration: ${migrationPath}`);

  const sql = neon(url);

  console.log('[1/3] CREATE TABLE alert_history ...');
  await withRetry(() =>
    sql`
      CREATE TABLE IF NOT EXISTS alert_history (
        rule_key       TEXT PRIMARY KEY,
        last_score     SMALLINT,
        last_fired_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `
  );
  console.log('ok');

  console.log('[2/3] CREATE INDEX idx_alert_history_fired ...');
  await withRetry(() =>
    sql`CREATE INDEX IF NOT EXISTS idx_alert_history_fired ON alert_history(last_fired_at DESC)`
  );
  console.log('ok');

  console.log('[3/3] Verify table via information_schema ...');
  const rows = await withRetry(
    () => sql`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'alert_history'
    `
  );
  if (rows.length === 0) {
    console.error('FAIL — alert_history not found in information_schema.tables');
    process.exit(1);
  }
  console.log('ok — alert_history exists');

  const countRows = await withRetry(() => sql`SELECT COUNT(*)::int AS n FROM alert_history`);
  console.log(`alert_history row count: ${countRows[0].n}`);

  // Suppress noise about raw not being used
  void raw;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
