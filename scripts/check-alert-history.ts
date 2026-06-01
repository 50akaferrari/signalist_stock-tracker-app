import { config as loadEnv } from 'dotenv';
import { neon } from '@neondatabase/serverless';

loadEnv({ path: '.env.local' });

async function main() {
  const sql = neon(process.env.DATABASE_URL!);
  const rows = await sql`SELECT * FROM alert_history WHERE rule_key LIKE 'score-swing:%'`;
  console.log(rows);
}

main();
