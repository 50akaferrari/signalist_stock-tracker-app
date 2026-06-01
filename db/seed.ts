/**
 * db/seed.ts — idempotent theme + theme_tickers seed.
 *
 * Usage: npx tsx db/seed.ts
 *
 * Safe to re-run: themes use ON CONFLICT (slug) DO NOTHING, tickers use
 * ON CONFLICT (theme_id, ticker) DO NOTHING.
 */

import { config as loadEnv } from 'dotenv';
loadEnv({ path: '.env.local' });

import { neon } from '@neondatabase/serverless';

const THEMES: Array<{ name: string; slug: string; tickers: string[] }> = [
  { name: 'AI',               slug: 'ai',               tickers: ['NVDA', 'MSFT', 'GOOGL', 'META', 'PLTR', 'AVGO', 'AMD'] },
  { name: 'Space',            slug: 'space',            tickers: ['RKLB', 'ASTS', 'LUNR', 'IRDM', 'RDW'] },
  { name: 'Crypto Majors',    slug: 'crypto-majors',    tickers: ['BTC', 'ETH', 'SOL', 'COIN', 'MSTR'] },
  { name: 'Semiconductors',   slug: 'semiconductors',   tickers: ['NVDA', 'AVGO', 'AMD', 'TSM', 'ASML', 'MU'] },
  { name: 'Defense',          slug: 'defense',          tickers: ['LMT', 'RTX', 'NOC', 'GD', 'BA'] },
  { name: 'Renewable Energy', slug: 'renewable-energy', tickers: ['ENPH', 'SEDG', 'FSLR', 'TSLA', 'NEE'] },
];

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error('DATABASE_URL is not set');
    process.exit(1);
  }
  const sql = neon(process.env.DATABASE_URL);

  for (const { name, slug, tickers } of THEMES) {
    await sql`INSERT INTO themes (name, slug) VALUES (${name}, ${slug}) ON CONFLICT (slug) DO NOTHING`;
    const rows = await sql`SELECT id FROM themes WHERE slug = ${slug}`;
    const themeId = rows[0].id as string;
    for (const ticker of tickers) {
      await sql`
        INSERT INTO theme_tickers (theme_id, ticker)
        VALUES (${themeId}, ${ticker})
        ON CONFLICT (theme_id, ticker) DO NOTHING
      `;
    }
    console.log(`ok  ${slug.padEnd(20)} (${tickers.length} tickers)`);
  }

  console.log('\n--- verification ---');
  const verify = await sql`
    SELECT themes.name, themes.slug, COUNT(t.ticker)::int AS count
    FROM themes
    LEFT JOIN theme_tickers t ON t.theme_id = themes.id
    GROUP BY themes.name, themes.slug
    ORDER BY themes.name
  `;
  for (const r of verify) {
    console.log(`${String(r.slug).padEnd(20)} ${String(r.name).padEnd(20)} ${r.count}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
