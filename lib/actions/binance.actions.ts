import type { QuoteData } from './finnhub.actions';

// Crypto symbols our system supports. Source of truth for symbol → Binance pair mapping.
export const CRYPTO_TO_BINANCE_PAIR: Record<string, string> = {
  BTC: 'BTCUSDT',
  ETH: 'ETHUSDT',
  SOL: 'SOLUSDT',
  ADA: 'ADAUSDT',
  DOT: 'DOTUSDT',
  AVAX: 'AVAXUSDT',
  MATIC: 'MATICUSDT',
  ATOM: 'ATOMUSDT',
  LINK: 'LINKUSDT',
  UNI: 'UNIUSDT',
};

export const SUPPORTED_CRYPTO = new Set(Object.keys(CRYPTO_TO_BINANCE_PAIR));

interface BinanceTicker24hr {
  symbol: string;
  lastPrice: string;
  priceChangePercent: string;
  quoteVolume: string;
}

export async function getCryptoQuote(symbol: string): Promise<QuoteData> {
  const empty: QuoteData = { symbol, price: null, changePercent: null, marketCap: null };
  const pair = CRYPTO_TO_BINANCE_PAIR[symbol.toUpperCase()];
  if (!pair) return empty;

  const apiKey = process.env.BINANCE_API_KEY ?? '';

  try {
    const res = await fetch(
      `https://api.binance.com/api/v3/ticker/24hr?symbol=${pair}`,
      {
        headers: apiKey ? { 'X-MBX-APIKEY': apiKey } : {},
        next: { revalidate: 60 },
      }
    );

    if (!res.ok) {
      console.warn(`Binance returned ${res.status} for ${symbol}`);
      return empty;
    }

    const data = (await res.json()) as BinanceTicker24hr;

    const price = parseFloat(data.lastPrice);
    const changePercent = parseFloat(data.priceChangePercent);

    return {
      symbol,
      price: Number.isFinite(price) ? price : null,
      changePercent: Number.isFinite(changePercent) ? changePercent : null,
      marketCap: null,
    };
  } catch (err) {
    console.warn(`Binance fetch failed for ${symbol}:`, err);
    return empty;
  }
}
