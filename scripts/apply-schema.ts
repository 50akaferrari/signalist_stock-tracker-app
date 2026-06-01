import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { config as loadEnv } from 'dotenv';
import { Pool } from '@neondatabase/serverless';

loadEnv({ path: '.env.local' });

const schemaPath = resolve('docs/07_postgres_schema.sql');
const raw = readFileSync(schemaPath, 'utf8');

function splitStatements(sql: string): string[] {
  const out: string[] = [];
  let buf = '';
  let inSingle = false;
  let inDouble = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < sql.length; i++) {
    const c = sql[i];
    const next = sql[i + 1];
    if (inLineComment) {
      buf += c;
      if (c === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      buf += c;
      if (c === '*' && next === '/') { buf += next; i++; inBlockComment = false; }
      continue;
    }
    if (!inSingle && !inDouble) {
      if (c === '-' && next === '-') { inLineComment = true; buf += c; continue; }
      if (c === '/' && next === '*') { inBlockComment = true; buf += c; continue; }
    }
    if (!inDouble && c === "'") inSingle = !inSingle;
    else if (!inSingle && c === '"') inDouble = !inDouble;

    if (c === ';' && !inSingle && !inDouble) {
      const trimmed = buf.trim();
      if (trimmed.length > 0) out.push(trimmed);
      buf = '';
    } else {
      buf += c;
    }
  }
  const tail = buf.trim();
  if (tail.length > 0) out.push(tail);
  return out;
}

async function main() {
  const url = process.env.POSTGRES_URL || process.env.DATABASE_URL;
  if (!url) {
    console.error('No POSTGRES_URL or DATABASE_URL in .env.local');
    process.exit(1);
  }

  const pool = new Pool({ connectionString: url });

  const statements = splitStatements(raw);
  console.log(`Parsed ${statements.length} statements from ${schemaPath}`);

  for (let i = 0; i < statements.length; i++) {
    const stmt = statements[i];
    const firstLine = stmt.split('\n').find((l) => l.trim().length > 0 && !l.trim().startsWith('--')) ?? '<empty>';
    const preview = firstLine.trim().slice(0, 80);
    process.stdout.write(`[${i + 1}/${statements.length}] ${preview} ... `);
    try {
      await pool.query(stmt);
      console.log('ok');
    } catch (err: any) {
      console.log('FAIL');
      console.error(err?.message || err);
      throw err;
    }
  }

  const tables = await pool.query(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name`
  );
  console.log('\n--- public tables ---');
  for (const row of tables.rows) console.log(row.table_name);

  await pool.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
