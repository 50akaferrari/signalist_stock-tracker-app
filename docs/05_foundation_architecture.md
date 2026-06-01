# Foundation Architecture — v1

One-page reference for the whole system. Everything we build in the next 2-3 weeks should map back to this.

---

## Stack summary

| Layer | Choice | Why |
|---|---|---|
| **Base repo** | Fork of [Signalist](https://github.com/adrianhajdin/signalist_stock-tracker-app) | Next.js 15, Shadcn UI, Better Auth, Inngest already wired |
| **Hosting** | Vercel (hobby tier) | Native to Next.js, free for personal use |
| **DB (auth/user)** | MongoDB Atlas free tier | Signalist already uses MongoDB via Mongoose; don't touch |
| **DB (news/scoring/themes)** | Vercel Postgres (Neon) | New. Aggregation SQL is cleaner here. Free tier covers v1 |
| **Background jobs** | Inngest (already in Signalist) | Solves Vercel's no-long-running-process problem |
| **LLM scoring** | Anthropic Claude Haiku 4.5 (`claude-haiku-4-5-20251001`) | Direct SDK call. Prompt caching on system message. Article-level dedup keeps cost in budget |
| **LLM daily briefs** | Google Gemini (free tier) | Pre-wired in Signalist's Inngest client via `step.ai.infer()`. Free. |
| **LLM fallback** | OpenAI gpt-4o-mini (not installed v1) | Cheaper backup if Claude rate-limits |
| **Price data** | yfinance (Yahoo) via API route | Free, US + international tickers |
| **News sources** | Free RSS feeds + StockTwits API | $0 |
| **Alerts** | Telegram Bot + existing Nodemailer SMTP | Reuse Signalist's existing `lib/nodemailer.ts` — no Resend needed |
| **Calendar** | Google Calendar API | OAuth, free |
| **Auth** | Better Auth (already in Signalist) + password gate | Single user |

---

## Architecture diagram

```
                    ┌──────────────────────────────┐
                    │   USER (you, on desktop)     │
                    └──────────────┬───────────────┘
                                   │
                                   ▼
                    ┌──────────────────────────────┐
                    │   Vercel — Next.js app       │
                    │   (forked Signalist)         │
                    │  ┌────────────────────────┐  │
                    │  │ Pages                  │  │
                    │  │  /             home    │  │
                    │  │  /index/[id]   detail  │  │
                    │  │  /settings     config  │  │
                    │  └────────────────────────┘  │
                    │  ┌────────────────────────┐  │
                    │  │ API routes (server)    │  │
                    │  │  /api/themes           │  │
                    │  │  /api/news             │  │
                    │  │  /api/scores           │  │
                    │  │  /api/score-now (LLM)  │  │
                    │  └────────────────────────┘  │
                    └───┬──────┬─────────────┬──────┘
                        │      │             │
            ┌───────────▼─┐ ┌──▼──────────┐ ┌▼──────────────────┐
            │ MongoDB     │ │ Vercel      │ │ Inngest           │
            │ Atlas       │ │ Postgres    │ │ (background)      │
            │ (existing)  │ │ (Neon, new) │ │  - news poll      │
            │             │ │             │ │  - LLM scoring    │
            │ Collections:│ │ Tables:     │ │  - aggregator     │
            │  users      │ │  themes     │ │  - daily brief    │
            │  sessions   │ │  theme_     │ │  - alerts         │
            │  accounts   │ │   tickers   │ │  - calendar sync  │
            │  watchlists │ │  scored_    │ └────┬──────────────┘
            │  (Signalist │ │   news      │      │
            │   defaults) │ │  theme_     │      ▼
            │             │ │   scores    │   ┌──────────────────┐
            │             │ │  alert_     │   │ External APIs    │
            │             │ │   rules     │   │  - RSS feeds     │
            └─────────────┘ └─────────────┘   │  - StockTwits    │
                                              │  - yfinance      │
                                              │  - OpenAI        │
                                              │  - Anthropic     │
                                              │  - Telegram bot  │
                                              │  - Google Cal    │
                                              └──────────────────┘
```

---

## Data model

### MongoDB (untouched — Signalist defaults)

```
users         (Better Auth)
sessions      (Better Auth)
accounts      (Better Auth)
watchlists    (Signalist's existing ticker tracking)
```

We do NOT add or modify any MongoDB collections. Signalist owns this layer.

### Postgres (new — for everything we add)

```
themes
  id (uuid), name, slug, description, created_at

theme_tickers
  theme_id, ticker, weight (default 1.0)
  PRIMARY KEY (theme_id, ticker)

scored_news
  (see 02_output_schema.md for the full DDL)

theme_scores
  theme_id, score, computed_at, top_news_ids (uuid[]), summary_text

alert_rules
  id, theme_id (nullable), condition_jsonb, channel, last_fired_at
```

Five new Postgres tables. No more in v1.

---

## Inngest scheduled functions

| Function | Schedule | What it does |
|---|---|---|
| `poll-rss` | every hour at :00 | fetches all RSS feeds, dedups, inserts raw articles |
| `score-news` | triggered by new article insert | runs LLM scoring prompt, writes to `scored_news` |
| `aggregate-scores` | every hour at :05 | recomputes `theme_scores` for all themes |
| `daily-brief` | 06:00 ET weekdays | generates per-theme brief via Claude Haiku |
| `alert-check` | every hour at :07 | evaluates alert rules, fires Telegram/email |
| `calendar-sync` | every hour at :10 | pushes new earnings/events to Google Calendar |

---

## File layout (forked Signalist)

```
app/
  page.tsx                       — home (daily briefing)
  index/[slug]/page.tsx          — per-index detail view
  settings/page.tsx              — manage themes + tickers
  api/
    themes/route.ts              — CRUD themes
    themes/[id]/tickers/route.ts — manage tickers in theme
    news/route.ts                — list news (filtered)
    scores/route.ts              — get theme scores
    alerts/route.ts              — CRUD alert rules

lib/inngest/                     — Signalist's actual convention
  client.ts                      — exists, pre-wired with Gemini AI helper
  functions.ts                   — registers all functions for serve()
  prompts.ts                     — existing prompts for sendSignUpEmail, sendDailyNewsSummary
  functions/                     — NEW subfolder for our additions
    poll-rss.ts
    score-news.ts
    aggregate-scores.ts
    daily-brief.ts               — may extend or replace sendDailyNewsSummary
    alert-check.ts
    calendar-sync.ts

lib/
  scoring/
    prompt.ts                    — exported prompt string (from 01_scoring_prompt.md)
    schema.ts                    — Zod schema (from 02_output_schema.md)
    aggregate.ts                 — math from 04_aggregation_math.md
  feeds/
    rss.ts                       — feed list + parser
    stocktwits.ts                — StockTwits client
  llm/
    openai.ts
    anthropic.ts
  alerts/
    telegram.ts
    email.ts
  calendar/
    google.ts

components/
  IndexCard.tsx                  — home tile per index
  NewsItem.tsx                   — single scored article
  ScoreGauge.tsx                 — bull/bear gauge
  TickerList.tsx                 — manage tickers in an index

db/
  schema.sql                     — all CREATE TABLE statements
  seed.ts                        — seed themes + tickers
```

---

## Build sequence (next 2-3 weeks)

### Week 1 — engine

1. Fork Signalist, get clean local run ✓ (in progress)
2. Provision MongoDB Atlas free cluster (for Signalist's existing auth/user)
3. Provision Vercel Postgres (for our new news/scoring tables)
4. Deploy clean to Vercel (just the UI shell — no logic yet)
5. Run Postgres schema migration (themes, theme_tickers, scored_news, theme_scores, alert_rules)
6. Implement `lib/scoring/` (prompt, schema from `docs/06_scoring_module.ts`)
7. Run test set from `03_test_news_set.md`, iterate prompt until 8/10 pass
8. Implement RSS poll Inngest function + dedup
9. Wire `score-news` Inngest function end-to-end (article → LLM → Postgres)
10. Implement `aggregate-scores` with math from `04_aggregation_math.md`

### Week 2 — UI + themes

1. Build `/settings` to CRUD themes + tickers
2. Seed example themes (AI, Space, Crypto Majors, Semiconductors)
3. Build home page with index cards
4. Build per-index detail page (gauge + news feed + top performers)
5. Implement StockTwits sentiment as parallel source

### Week 3 — alerts + briefs + polish

1. Telegram bot setup + alert rule engine
2. Email digest via Resend
3. Daily brief generator (Claude Haiku)
4. Google Calendar sync
5. Cost monitor dashboard
6. Bug bash + you start using daily

---

## Cost budget — actual numbers

| Item | Monthly cost |
|---|---|
| Vercel Hobby | $0 |
| MongoDB Atlas free tier (auth/user) | $0 |
| Vercel Postgres (Neon) free tier (news/scoring) | $0 |
| Claude Haiku 4.5 scoring (~300 unique articles/day, cached system) | ~$5-9 |
| Gemini briefs (~10 calls/day, free tier) | $0 |
| Anthropic Haiku fallback (if needed) | ~$0.50 |
| Telegram bot | $0 |
| Email via existing Nodemailer SMTP | $0 |
| StockTwits API | $0 |
| RSS / yfinance | $0 |
| **Total** | **~$5-9** |

**Massive headroom now — ~$20-25/mo cushion.** This unlocks future upgrades: more polling, premium news sources, or routing some scoring through Claude Sonnet for higher quality. **Article-level dedup is what makes this work** — never re-score the same article per ticker.

---

## Risk register

| Risk | Mitigation |
|---|---|
| LLM cost overruns | Daily cost cap in Inngest; cut polling if exceeded |
| Bad RSS data quality | Dedup hard + drop articles <50 chars body |
| Score inconsistency | temp=0.1 + Zod validation + retry on parse fail |
| Signalist breaking changes | Pin to specific commit; don't track upstream |
| Vercel Postgres free tier limit | Monitor storage; rotate old news after 30 days |
| Inngest free tier limit (50k steps/mo) | Batch news scoring (one step per batch of 10) |

---

## Open decisions to make before Phase 1 build

1. **Score scale UI** — proposed: -100 to +100 number + colored gauge + label. Confirm.
2. **Seed themes** — proposed list:
   - AI: NVDA, MSFT, GOOGL, META, PLTR, AVGO, AMD
   - Space: RKLB, ASTS, LUNR, IRDM, RDW
   - Crypto Majors: BTC, ETH, SOL, COIN, MSTR
   - Semiconductors: NVDA, AVGO, AMD, TSM, ASML, MU
   - Defense: LMT, RTX, NOC, GD, BA
3. **Telegram bot** — you'll create the bot (BotFather) and provide token, or want me to walk you through it?
4. **OpenAI + Anthropic + Google API key delivery** — Vercel env vars; you paste, I never see them
