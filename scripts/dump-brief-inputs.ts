import { config } from 'dotenv';
import { neon } from '@neondatabase/serverless';
config({ path: '.env.local' });

async function main() {
  const sql = neon(process.env.DATABASE_URL!);
  const themes = await sql`
    SELECT t.name, ts.score
    FROM themes t JOIN theme_scores ts ON ts.theme_id = t.id
    WHERE ts.score IS NOT NULL
    ORDER BY ABS(ts.score) DESC
  `;
  const news = await sql`
    SELECT s.tickers[1] AS ticker, s.headline, s.score, s.reasoning
    FROM scored_news s
    WHERE s.scored_at > NOW() - INTERVAL '24 hours'
      AND s.confidence >= 0.7
    ORDER BY (s.severity * s.impact * s.confidence) DESC
    LIMIT 10
  `;
  console.log('--- THEMES ---');
  console.log(JSON.stringify(themes, null, 2));
  console.log('\n--- NEWS ---');
  console.log(JSON.stringify(news, null, 2));
}
main();
