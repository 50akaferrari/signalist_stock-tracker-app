import { config as loadEnv } from 'dotenv';
import { neon } from '@neondatabase/serverless';

loadEnv({ path: '.env.local' });

async function main() {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) {
    console.error('No DATABASE_URL');
    process.exit(1);
  }
  const sql = neon(url);

  console.log('Defense current score:');
  const cur = await sql`
    SELECT t.id, t.name, ts.score
    FROM themes t
    LEFT JOIN theme_scores ts ON ts.theme_id = t.id
    WHERE t.slug = 'defense'
  `;
  console.log(cur);

  console.log('\nForcing alert_history with last_score=5, last_fired_at=NOW()-2h ...');
  const ins = await sql`
    INSERT INTO alert_history (rule_key, last_score, last_fired_at)
    SELECT 'score-swing:' || id::text, 5, NOW() - INTERVAL '2 hours'
    FROM themes WHERE slug = 'defense'
    ON CONFLICT (rule_key) DO UPDATE SET
      last_score = EXCLUDED.last_score,
      last_fired_at = EXCLUDED.last_fired_at
    RETURNING rule_key, last_score, last_fired_at
  `;
  console.log(ins);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
