import { getQuote, type QuoteData } from './finnhub.actions';
import { getCryptoQuote, SUPPORTED_CRYPTO } from './binance.actions';

export type { QuoteData };

export async function getQuoteForTicker(symbol: string): Promise<QuoteData> {
  if (SUPPORTED_CRYPTO.has(symbol.toUpperCase())) {
    return getCryptoQuote(symbol);
  }
  return getQuote(symbol);
}
