# Binance Integration — Crypto Quotes

Replaces the "all-null for crypto" suppression in `getQuote()` with real Binance data for price + 24h change.

---

## Why Binance

- Real-time (Binance is the exchange, not an aggregator)
- Free public endpoint, no auth strictly required (but we use API key for higher rate limits)
- `/ticker/24hr` returns everything we need in one call

## What Binance does NOT give us

- **Market cap** — Binance doesn't track circulating supply. We show "—" for crypto cap in v1. CoinGecko in v1.1.

---

## File layout

```
lib/actions/
  finnhub.actions.ts   ← existing, equities only
  binance.actions.ts   ← NEW, crypto only
  quote.ts             ← NEW, unified router
```

The page only ever calls `getQuoteForTicker()` from `quote.ts` — it doesn't care which provider answers.

---

## `lib/actions/binance.actions.ts`

```ts
import type { QuoteData } from "./finnhub.actions";

// Crypto symbols our system supports. Source of truth for symbol → Binance pair mapping.
export const CRYPTO_TO_BINANCE_PAIR: Record<string, string> = {
  BTC: "BTCUSDT",
  ETH: "ETHUSDT",
  SOL: "SOLUSDT",
  ADA: "ADAUSDT",
  DOT: "DOTUSDT",
  AVAX: "AVAXUSDT",
  MATIC: "MATICUSDT",
  ATOM: "ATOMUSDT",
  LINK: "LINKUSDT",
  UNI: "UNIUSDT",
};

export const SUPPORTED_CRYPTO = new Set(Object.keys(CRYPTO_TO_BINANCE_PAIR));

interface BinanceTicker24hr {
  symbol: string;
  lastPrice: string;
  priceChangePercent: string;
  quoteVolume: string;
}

export async function getCryptoQuote(symbol: string): Promise<QuoteData> {
  const pair = CRYPTO_TO_BINANCE_PAIR[symbol.toUpperCase()];
  if (!pair) {
    return { symbol, price: null, changePercent: null, marketCap: null };
  }

  const apiKey = process.env.BINANCE_API_KEY ?? "";

  try {
    const res = await fetch(
      `https://api.binance.com/api/v3/ticker/24hr?symbol=${pair}`,
      {
        headers: apiKey ? { "X-MBX-APIKEY": apiKey } : {},
        next: { revalidate: 60 }, // 60s cache, matches equity quotes
      }
    );

    if (!res.ok) {
      console.warn(`Binance returned ${res.status} for ${symbol}`);
      return { symbol, price: null, changePercent: null, marketCap: null };
    }

    const data = (await res.json()) as BinanceTicker24hr;

    return {
      symbol,
      price: parseFloat(data.lastPrice),
      changePercent: parseFloat(data.priceChangePercent),
      marketCap: null, // Not available from Binance; CoinGecko in v1.1
    };
  } catch (err) {
    console.warn(`Binance fetch failed for ${symbol}:`, err);
    return { symbol, price: null, changePercent: null, marketCap: null };
  }
}
```

---

## `lib/actions/quote.ts` (unified router)

```ts
import { getQuote, type QuoteData } from "./finnhub.actions";
import { getCryptoQuote, SUPPORTED_CRYPTO } from "./binance.actions";

export type { QuoteData };

export async function getQuoteForTicker(symbol: string): Promise<QuoteData> {
  if (SUPPORTED_CRYPTO.has(symbol.toUpperCase())) {
    return getCryptoQuote(symbol);
  }
  return getQuote(symbol);
}
```

---

## Refactor `getQuote()` in `finnhub.actions.ts`

**Remove** the crypto suppression block we added earlier:

```ts
// DELETE THIS:
const CRYPTO_SYMBOLS = new Set(["BTC", "ETH", "SOL", "ADA", ...]);
if (CRYPTO_SYMBOLS.has(symbol.toUpperCase())) {
  return { symbol, price: null, changePercent: null, marketCap: null };
}
```

The router now handles the dispatch. Equity path stays clean.

---

## Update `app/(root)/index/[slug]/page.tsx`

Replace `getQuote` import with `getQuoteForTicker`:

```ts
import { getQuoteForTicker } from "@/lib/actions/quote";

// ... existing code ...

const quotes = await Promise.all(
  tickers.map((t) => getQuoteForTicker(t.ticker).catch(() => ({
    symbol: t.ticker, price: null, changePercent: null, marketCap: null
  })))
);
```

---

## TickerPill — handle no-market-cap case

In `components/TickerPill.tsx`, the existing logic already hides the footer when all three quote fields are null. **New case:** crypto has price+change but null market cap. Two rendering options:

**Option 1 (recommended):** show price + change on row 1, omit row 2 if market cap is null.

```tsx
{(price !== null || changePercent !== null || marketCap !== null) && (
  <>
    <Separator className="my-3" />
    <div className="flex items-baseline justify-between text-sm tabular-nums">
      <span>{fmtPrice(price)}</span>
      <span className={changeColorClass(changePercent)}>
        {fmtChange(changePercent).text}
      </span>
    </div>
    {marketCap !== null && (
      <p className="text-xs text-muted-foreground mt-1">
        {fmtMarketCap(marketCap)} cap
      </p>
    )}
  </>
)}
```

This way BTC/ETH/SOL show price + change, no "cap: —" line. Clean.

---

## Expected outcome

Before:

```
┌────────┐
│ BTC    │
│ -34    │  ← our score
│ 4 news │
└────────┘  ← no footer (was suppressed)
```

After:

```
┌────────────────┐
│ BTC            │
│ -34            │
│ 4 news         │
│ ─────────      │
│ $97,420  -2.1% │  ← real Binance data
└────────────────┘  ← no market cap line
```

---

## Cost / rate limits

- Binance: 1200 weight/min on `/ticker/24hr` (each call = 1 weight)
- We do ~5 crypto calls per page load with 60s cache
- **No cost** — Binance public API is free
- **No risk** — we're using read-only keys

---

## What we're NOT doing in v1

- ❌ Signed/authenticated Binance endpoints (no need for ticker data)
- ❌ Market cap (CoinGecko in v1.1)
- ❌ WebSocket streaming (would be nice but adds complexity)
- ❌ Other exchanges (Coinbase, Kraken) — Binance volume coverage is sufficient
