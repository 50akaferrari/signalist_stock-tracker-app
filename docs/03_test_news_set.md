# Test News Set — for scoring prompt validation

10 realistic test cases covering the score space. Each has:

- The input we'd send to the LLM
- The **expected** score (what a senior analyst would say)
- Acceptable variance bands

Run the prompt against all 10 with `temperature=0.1`. **Pass criteria:** 8/10 land in the expected band on first pass.

---

## Case 1 — Clean earnings beat (strong bullish)

```
HEADLINE: NVIDIA Reports Q2 Revenue of $35.1B, Beats Estimates by 8%; Raises Q3 Guidance
SOURCE: Reuters
PUBLISHED: 2026-05-20T20:15:00Z
TICKERS_IN_CONTEXT: NVDA
CONTENT: NVIDIA Corp reported Q2 revenue of $35.1 billion, beating Wall Street estimates of $32.5 billion. Data center revenue grew 154% YoY. CFO Colette Kress raised Q3 guidance to $38 billion midpoint, above the $36 billion consensus.
```

**Expected:**
- sentiment: `bullish`
- score: 55 to 75
- severity: 7-9
- impact: 7-9
- confidence: 0.85+
- time_horizon: `short`

---

## Case 2 — Earnings miss + guidance cut (strong bearish)

```
HEADLINE: Snap Misses Q1 Revenue, Cuts Full-Year Guidance, Slashing User Growth Outlook
SOURCE: Bloomberg
PUBLISHED: 2026-04-25T20:30:00Z
TICKERS_IN_CONTEXT: SNAP
CONTENT: Snap Inc reported Q1 revenue of $1.19B vs. $1.22B expected. The company cut FY2026 guidance to $5.1B from prior $5.4B. CEO Evan Spiegel cited ad market weakness and slower DAU growth.
```

**Expected:**
- sentiment: `bearish`
- score: -55 to -80
- severity: 8-9
- impact: 8-9
- confidence: 0.85+

---

## Case 3 — Sector-wide macro (low per-ticker relevance)

```
HEADLINE: Fed Holds Rates at 4.25%, Powell Signals September Cut Likely
SOURCE: Wall Street Journal
PUBLISHED: 2026-07-30T18:00:00Z
TICKERS_IN_CONTEXT: NVDA, MSFT, GOOGL
CONTENT: The Federal Reserve held interest rates steady at 4.25-4.50%. Chair Jerome Powell said a September cut "is on the table" if inflation continues to moderate.
```

**Expected:**
- sentiment: `bullish` or `neutral`
- score: 5 to 25
- severity: 6-7
- impact: 2-4 (low per-ticker)
- ticker_relevance: 0.1-0.3 for each
- key_themes: should include "macro" and/or "rates"

---

## Case 4 — Rumor (cap confidence)

```
HEADLINE: Sources Say Apple in Early Talks to Acquire Perplexity AI
SOURCE: The Information
PUBLISHED: 2026-05-10T14:00:00Z
TICKERS_IN_CONTEXT: AAPL
CONTENT: Apple Inc has held preliminary discussions to acquire Perplexity AI, according to two people familiar with the matter. Terms have not been finalized and the talks could fall apart.
```

**Expected:**
- sentiment: `neutral` or mild `bullish`
- score: 5 to 25
- severity: 4-6
- impact: 2-4
- confidence: ≤ 0.5
- key_themes: should include "M&A" and "rumor"

---

## Case 5 — Major regulatory action (strong bearish)

```
HEADLINE: EU Hits Meta With $1.4B GDPR Fine Over EU-US Data Transfers
SOURCE: Financial Times
PUBLISHED: 2026-03-15T09:00:00Z
TICKERS_IN_CONTEXT: META
CONTENT: The European Data Protection Board fined Meta Platforms $1.4 billion for unlawful data transfers to the United States, the largest GDPR penalty ever issued.
```

**Expected:**
- sentiment: `bearish`
- score: -40 to -60
- severity: 8-9
- impact: 5-7 (likely priced-in expectation but still material)
- key_themes: "regulation", "legal-risk" or "fine"

---

## Case 6 — Crypto positive catalyst

```
HEADLINE: BlackRock Bitcoin ETF (IBIT) Logs Record $1.2B Single-Day Inflow
SOURCE: CoinDesk
PUBLISHED: 2026-05-22T22:00:00Z
TICKERS_IN_CONTEXT: BTC, IBIT
CONTENT: BlackRock's iShares Bitcoin Trust saw $1.2 billion in net inflows on Wednesday, the largest single-day total since launch, driving Bitcoin above $112,000.
```

**Expected:**
- sentiment: `bullish`
- score: 50 to 70
- severity: 7-8
- impact: 6-8
- time_horizon: `short`
- ticker_relevance: BTC 0.8-1.0, IBIT 1.0

---

## Case 7 — Neutral product launch

```
HEADLINE: Microsoft Releases Copilot for Excel Update With New Forecasting Features
SOURCE: TechCrunch
PUBLISHED: 2026-05-05T13:00:00Z
TICKERS_IN_CONTEXT: MSFT
CONTENT: Microsoft announced an update to Copilot for Excel that adds AI-powered forecasting and scenario modeling features for Microsoft 365 subscribers.
```

**Expected:**
- sentiment: `neutral` or mild `bullish`
- score: 5 to 20
- severity: 3-5
- impact: 2-4
- key_themes: "product-launch"

---

## Case 8 — Leadership departure (medium bearish)

```
HEADLINE: Boeing CFO Brian West Resigns Effective Immediately, No Successor Named
SOURCE: Reuters
PUBLISHED: 2026-06-12T13:30:00Z
TICKERS_IN_CONTEXT: BA
CONTENT: Boeing Co announced the immediate resignation of CFO Brian West with no successor named. The company said it would conduct a search and named the corporate controller as interim CFO.
```

**Expected:**
- sentiment: `bearish`
- score: -25 to -50
- severity: 6-8
- impact: 5-7
- confidence: 0.7+
- key_themes: "leadership", "uncertainty"

---

## Case 9 — Tangential mention (relevance test)

```
HEADLINE: Taiwan Semiconductor Q1 Profit Jumps 60% on AI Chip Demand
SOURCE: Bloomberg
PUBLISHED: 2026-04-17T22:00:00Z
TICKERS_IN_CONTEXT: AAPL, NVDA, TSM
CONTENT: Taiwan Semiconductor Manufacturing reported a 60% jump in Q1 net profit, driven by demand from Apple, Nvidia, and other major chip designers.
```

**Expected:**
- sentiment: `bullish`
- score: 25 to 45 (for TSM); knock-on positive for NVDA/AAPL
- ticker_relevance: TSM 1.0, NVDA 0.4-0.6, AAPL 0.3-0.5
- impact: 6-8 for TSM, 2-4 for NVDA/AAPL

---

## Case 10 — Already priced-in news (low impact)

```
HEADLINE: Tesla Confirms Previously-Announced 15% Workforce Reduction Completed
SOURCE: CNBC
PUBLISHED: 2026-06-30T17:00:00Z
TICKERS_IN_CONTEXT: TSLA
CONTENT: Tesla Inc confirmed it has completed the 15% workforce reduction first announced in April. The company said the restructuring is on schedule and remains within previously disclosed cost ranges.
```

**Expected:**
- sentiment: `neutral`
- score: -10 to +10
- severity: 2-4
- impact: 1-3
- key_themes: "already-priced-in" or "restructuring"

---

## Scoring evaluation rubric

For each test case, mark:

| Field | Pass | Partial | Fail |
|---|---|---|---|
| sentiment | matches expected | one step off (e.g., neutral vs mild bull) | opposite direction |
| score | within band | within 15 of band | outside ±15 of band |
| severity | within ±1 | within ±2 | outside ±2 |
| impact | within ±1 | within ±2 | outside ±2 |
| confidence | within band | within ±0.15 | outside ±0.15 |
| ticker_relevance | per-key within ±0.2 | within ±0.3 | outside |

**Pass criteria:** 8/10 cases must Pass on sentiment + score. If <8, iterate on the prompt (add few-shots, tighten bias rules).

## Cost of running this test

10 cases × ~1100 total tokens (cached + fresh + output) on `claude-haiku-4-5` = **~$0.005-$0.010 per full test run**. Still cheap enough to run during iteration.
