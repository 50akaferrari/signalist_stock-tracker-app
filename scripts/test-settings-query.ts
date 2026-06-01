import { config } from 'dotenv';
config({ path: '.env.local' });

async function main() {
  const { listThemesWithTickers } = await import('../db/queries');
  const themes = await listThemesWithTickers();
  console.log(`themes: ${themes.length}`);
  for (const t of themes) {
    console.log(`  ${t.slug.padEnd(20)} ${t.name.padEnd(20)} [${t.tickers.join(', ')}]`);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
