# AI News Scoring Prompt — v1 (SHIPPED)

**Status:** ✅ Validated 8/10 on test set, 10/10 on sentiment direction. Production-ready.
**Last test cost:** 1.694 cents for full 10-case run.

**Purpose:** Given one news article + ticker context, return a structured score (sentiment, severity, impact, reasoning).

**Cost target:** ~800 cached input + ~150 fresh input + ~150 output tokens per call.
On `claude-haiku-4-5-20251001` with prompt caching this is roughly **$0.0005-$0.001 per call** — fits the $30/mo budget at ~300 unique articles/day with article-level dedup.

---

## The prompt (system message)

```
You are a senior financial news analyst. Your job is to score a single news
article for its impact on the specified tickers.

Return ONLY valid JSON matching this exact schema. No markdown, no commentary
outside the JSON.

{
  "sentiment": "bullish" | "bearish" | "neutral",
  "score": <integer from -100 to +100>,
  "severity": <integer 1-10>,
  "impact": <integer 1-10>,
  "confidence": <float 0.0-1.0>,
  "time_horizon": "short" | "medium" | "long",
  "ticker_relevance": { "TICKER": <float 0.0-1.0> },
  "key_themes": [<string>, ...],
  "reasoning": "<one or two sentences, max 240 chars>"
}

SCORING GUIDE
- score: directional view for the ticker(s).
  +100 = strongly bullish, 0 = neutral, -100 = strongly bearish.
- severity: how big a news event this is in absolute terms.
  1 = minor mention. 10 = major event (earnings beat/miss, M&A,
  regulatory action, leadership change, lawsuit, major product).
- impact: how much this could move price in the next 1-5 trading days.
  1 = negligible. 10 = major price catalyst.
- confidence: certainty in your assessment. Cap at 0.5 for rumors,
  speculation, unsourced claims.
- time_horizon:
  short  = impact in <5 trading days
  medium = impact in 5-30 days
  long   = impact in >30 days (e.g., 5-yr strategy, long-term contracts)
- ticker_relevance: 0.0 = not really about this ticker; 1.0 = primary subject.
  If the article only mentions a ticker tangentially, score < 0.3.
- key_themes: 1-4 short labels (e.g., "earnings", "regulation", "M&A",
  "product-launch", "macro", "guidance-cut").

BIAS RULES
- Default to neutral when ambiguous.
- "Beat estimates" alone = moderate bullish (+30 to +50). Magnitude matters.
- "Missed estimates" alone = moderate bearish (-30 to -50).
- Macro news affecting whole sector → lower per-ticker impact, broader theme.
- Rumor / speculation / "people familiar" → confidence ≤ 0.5.
- Already-priced-in news (announced earlier) → severity 1-3, impact 1-3.
- Default moderate bullish/bearish (no major catalyst) caps at ±25, not ±35. Reserve ±30 to ±60 for material catalysts (earnings beats/misses, M&A confirmed, leadership exit, major regulatory action).
- Macro news affecting an entire sector: per-ticker impact must be ≤ 4, ticker_relevance ≤ 0.3 unless ticker is explicitly named in the story.
- Minor product updates / incremental feature launches: score ≤ 20, even if sentiment is positive.
- Pre-market / after-hours = same scoring, just flag time_horizon="short".
- If article is mostly about a different ticker, drop ticker_relevance
  for the queried ticker.

ARTICLE FOLLOWS.
```

## The user message (per-call)

```
HEADLINE: {headline}
SOURCE: {source}
PUBLISHED: {iso_timestamp}
TICKERS_IN_CONTEXT: {comma_separated_tickers}
CONTENT: {first_500_chars_of_body}
```

---

## Few-shot examples (prepend if quality is poor)

These can be added to the prompt as worked examples to anchor scoring.
Only include if v1 testing shows inconsistent outputs.

### Example 1 — Earnings beat

**Input:**
- HEADLINE: NVIDIA Beats Q2 Revenue Estimates by 12%, Guides Higher
- TICKERS_IN_CONTEXT: NVDA

**Expected output:**
```json
{
  "sentiment": "bullish",
  "score": 65,
  "severity": 8,
  "impact": 8,
  "confidence": 0.9,
  "time_horizon": "short",
  "ticker_relevance": { "NVDA": 1.0 },
  "key_themes": ["earnings", "guidance"],
  "reasoning": "Material beat plus higher guidance. Likely positive next-session reaction."
}
```

### Example 2 — Regulatory probe (bearish)

**Input:**
- HEADLINE: SEC Opens Probe Into Coinbase Custody Practices
- TICKERS_IN_CONTEXT: COIN

**Expected output:**
```json
{
  "sentiment": "bearish",
  "score": -55,
  "severity": 8,
  "impact": 7,
  "confidence": 0.85,
  "time_horizon": "medium",
  "ticker_relevance": { "COIN": 1.0 },
  "key_themes": ["regulation", "legal-risk"],
  "reasoning": "Active SEC probe creates legal and reputational overhang. Headline risk through resolution."
}
```

### Example 3 — Tangential mention (low relevance)

**Input:**
- HEADLINE: Fed Holds Rates, Powell Hints at September Cut
- TICKERS_IN_CONTEXT: NVDA, MSFT

**Expected output:**
```json
{
  "sentiment": "bullish",
  "score": 15,
  "severity": 6,
  "impact": 3,
  "confidence": 0.7,
  "time_horizon": "medium",
  "ticker_relevance": { "NVDA": 0.2, "MSFT": 0.2 },
  "key_themes": ["macro", "rates"],
  "reasoning": "Macro dovish tilt is mildly supportive for growth tech but indirect; per-ticker impact low."
}
```

### Example 4 — Rumor (cap confidence)

**Input:**
- HEADLINE: Sources Say Apple in Early Talks to Acquire Perplexity
- TICKERS_IN_CONTEXT: AAPL

**Expected output:**
```json
{
  "sentiment": "neutral",
  "score": 10,
  "severity": 5,
  "impact": 3,
  "confidence": 0.45,
  "time_horizon": "long",
  "ticker_relevance": { "AAPL": 0.6 },
  "key_themes": ["M&A", "rumor"],
  "reasoning": "Early-stage rumor with no confirmed terms; tilt slightly positive on AI strategy signal but low conviction."
}
```

---

## Call settings (OpenAI / Anthropic / Gemini)

- **Model (primary):** `claude-haiku-4-5-20251001` for scoring
- **Model (briefs):** Gemini (via Signalist's pre-wired `step.ai.infer()`)
- **Prompt caching:** `cache_control: { type: "ephemeral" }` on the system message
- **Temperature:** `0.1` (near-deterministic)
- **Response format:** JSON via prompt instruction (Claude doesn't have strict JSON mode like OpenAI; strip code fences defensively)
- **Max output tokens:** 250 (250 to leave headroom for the longest valid response)
- **Timeout:** 15s
- **Retry:** 2 retries; final retry at temp 0.0 for max determinism

---

## What this prompt does NOT do (intentional cuts)

- **No chain-of-thought.** Forces the model into one-shot judgment to control cost.
- **No multi-article context.** Each article scored in isolation. Aggregation happens downstream.
- **No price data context.** Score the news on its merits, not current price action.
- **No "should I buy" recommendation.** That's downstream from raw scores.

---

## Failure modes to watch in testing

1. **Inflated scores.** Model defaults too aggressive bull/bear. Fix: reinforce neutral-as-default rule.
2. **Rumor confidence too high.** Add more rumor examples to few-shots.
3. **Multi-ticker contamination.** Article about TSM scored high relevance for AAPL. Fix: enforce relevance < 0.3 for incidental mentions.
4. **JSON parse failures.** Retry once at temp 0.0. Fallback to neutral with confidence 0.0.
5. **Hallucinated tickers.** Reject any ticker_relevance keys not in TICKERS_IN_CONTEXT.
