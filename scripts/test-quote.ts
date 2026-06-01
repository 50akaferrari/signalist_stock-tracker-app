import { config } from 'dotenv';
config({ path: '.env.local' });

async function main() {
  const { getQuoteForTicker } = await import('../lib/actions/quote');
  const symbols = ['BTC', 'ETH', 'SOL', 'COIN', 'MSTR', 'NVDA', 'RTX'];
  for (const s of symbols) {
    const q = await getQuoteForTicker(s);
    console.log(s.padEnd(6), JSON.stringify(q));
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
