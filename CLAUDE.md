# News Dashboard — project context for Claude Code

You are helping build a personal stock + crypto news dashboard. The architect (Claude in Cowork) has already designed the foundation. **Read `docs/` first.** Everything you need is there.

## Read these first, in order

1. `docs/05_foundation_architecture.md` — the one-page reference. Stack, data model, file layout, build sequence, cost budget. **Start here.**
2. `docs/01_scoring_prompt.md` — the LLM scoring prompt + few-shot examples.
3. `docs/02_output_schema.md` — JSON schema + TypeScript types + Postgres table for scored news.
4. `docs/03_test_news_set.md` — 10 test cases for validating the scoring prompt.
5. `docs/04_aggregation_math.md` — per-ticker → per-index score rollup.
6. `docs/06_scoring_module.ts` — drop-in TypeScript module. Will live at `lib/scoring/index.ts`.

## Project facts

- **Base repo:** fork of [Signalist](https://github.com/adrianhajdin/signalist_stock-tracker-app) — Next.js 15, Shadcn UI, Better Auth, Inngest already wired.
- **Hosting:** Vercel hobby tier.
- **Databases (dual):**
  - **MongoDB Atlas free tier** — keeps Signalist's existing auth/user/watchlist collections. **Do not modify** `database/mongoose.ts` or any auth code.
  - **Vercel Postgres (Neon free tier)** — for all NEW tables: `themes`, `theme_tickers`, `scored_news`, `theme_scores`, `alert_rules`.
- **LLM (v1):**
  - **Anthropic Claude Haiku 4.5** (`claude-haiku-4-5-20251001`) for news scoring. Direct SDK call inside Inngest steps. Uses prompt caching on the system message to keep cost down.
  - **Google Gemini** for daily briefs via `step.ai.infer()` — already wired in `lib/inngest/client.ts`. Free tier.
  - OpenAI reserved as future fallback (not installed in v1).
- **Article-level dedup is mandatory.** Score each unique article ONCE with all relevant tickers in context — never score the same article multiple times per ticker. The prompt's `ticker_relevance` field apportions across tickers from a single call.
- **News sources:** Pending decision — Signalist already integrates Finnhub (see `lib/actions/finnhub.actions.ts`). We may use Finnhub instead of / alongside RSS depending on rate limits. RSS + StockTwits remain on the table. No Twitter/X.
- **Notifications:** Telegram bot + existing Nodemailer SMTP (already in Signalist as `lib/nodemailer.ts`). **Do not add Resend** — we reuse what's there. WhatsApp deferred to v2.
- **Auth:** Better Auth (single-user, password-gated).
- **Calendar:** Google Calendar API.
- **Budget cap:** $30/mo total. LLM is ~$27 of that. Be cost-conscious.

## Build sequence (3 weeks to MVP)

### Week 1 — engine
- [ ] Get clean local run of forked Signalist (no logic changes yet)
- [ ] Provision MongoDB Atlas free cluster, point Signalist's `MONGODB_URI` at it
- [ ] Provision Vercel Postgres, get `DATABASE_URL`
- [ ] Verify clean Vercel deploy of forked Signalist (UI shell only)
- [ ] Run Postgres schema migration (DDL from `docs/02_output_schema.md` + theme tables)
- [ ] Drop `docs/06_scoring_module.ts` into `lib/scoring/index.ts` and wire to OpenAI env var
- [ ] Run test set from `docs/03_test_news_set.md` against the prompt; iterate until 8/10 pass
- [ ] Implement RSS polling worker as an Inngest function (`lib/inngest/functions/poll-rss.ts`)
- [ ] Wire `score-news` Inngest function: triggered by new article inserts
- [ ] Implement `aggregate-scores` Inngest function using math from `docs/04_aggregation_math.md`

### Week 2 — UI + themes
- [ ] Build `/settings` page: CRUD themes + their tickers
- [ ] Seed example themes (see open decisions in `docs/05_foundation_architecture.md`)
- [ ] Build home page: grid of index cards with score gauges
- [ ] Build `/index/[slug]` detail page: gauge + news feed + top performers
- [ ] Add StockTwits sentiment as a parallel news source

### Week 3 — alerts, briefs, polish
- [ ] Telegram bot + alert rule engine
- [ ] Resend email digest
- [ ] Daily brief generator (Claude Haiku, one call per theme)
- [ ] Google Calendar sync (OAuth + push events)
- [ ] Cost monitor dashboard widget
- [ ] Smoke test, fix bugs, hand back to user

## Discovered in audit (not in original spec)

- **Finnhub integration exists** at `lib/actions/finnhub.actions.ts` — provides `getNews(symbols)`. Tier and rate limits unknown until investigated.
- **`TRADINGVIEW_SYMBOL_MAPPING_PROMPT`** in `lib/inngest/prompts.ts` — maps Finnhub → TradingView symbols. Use this when we embed charts in index detail pages (Week 2).
- **Nodemailer SMTP already wired** at `lib/nodemailer.ts`. Use it for alert emails — do not add Resend.

## Signalist conventions to follow

- **Inngest functions live at `lib/inngest/functions/`** (not `inngest/` at repo root). Register them in `lib/inngest/functions.ts` so they're picked up by `app/api/inngest/route.ts` via `serve({ client, functions: [...] })`.
- **Route groups:** `(auth)` for unauthenticated pages, `(root)` for authenticated app. All our new pages (`/index/[slug]`, `/settings`) go under `app/(root)/`.
- **Inngest client is pre-wired with Gemini** — use `step.ai.infer()` for Gemini calls (great for daily briefs). For OpenAI scoring, call the OpenAI SDK directly inside the Inngest step.
- **Two existing Inngest functions:** `sendSignUpEmail`, `sendDailyNewsSummary`. **Audit these before adding new ones** — the daily news one may overlap with our planned `daily-brief` function.

## Working principles

1. **Cost discipline.** Every LLM call costs money. Cache aggressively. Dedup news by `article_hash`. Drop low-confidence scores.
2. **Don't fight Signalist.** Reuse its auth, Inngest setup, Shadcn components. Extend rather than rewrite.
3. **Type safety end-to-end.** Zod-validate every LLM output. TypeScript everywhere.
4. **Small commits.** One feature per commit, clear messages.
5. **Test the prompt first.** Don't build the UI before validating the scoring engine on the test set.

## Open decisions (ask the user before building)

These are flagged at the bottom of `docs/05_foundation_architecture.md`:

1. Score scale UI direction (proposed: -100 to +100 + colored gauge + label)
2. Approve seed themes list
3. Telegram bot creation (DIY vs walkthrough)
4. API key delivery via Vercel env vars

## What NOT to do in v1

- No mobile UI work (desktop only).
- No WhatsApp integration (deferred).
- No Twitter/X scraping.
- No price prediction or trading recommendations.
- No multi-user / multi-tenant features.
- No premium news APIs (free RSS + StockTwits only).
