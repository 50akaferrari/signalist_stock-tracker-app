import Link from 'next/link';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export default function HowItWorksPage() {
  return (
    <main className="container mx-auto py-8 space-y-10 max-w-4xl">
      <div>
        <Link href="/" className="text-sm text-muted-foreground hover:text-foreground">
          ← Back to dashboard
        </Link>
      </div>

      <header className="space-y-3">
        <h1 className="text-4xl font-bold">How it works</h1>
        <p className="text-sm text-muted-foreground">
          A no-jargon breakdown of what&apos;s happening behind your dashboard.
        </p>
      </header>

      <nav className="flex flex-wrap items-center gap-2 text-sm border-y py-3">
        <a href="#pipeline" className="text-muted-foreground hover:text-foreground">The pipeline</a>
        <span className="text-muted-foreground">·</span>
        <a href="#scoring" className="text-muted-foreground hover:text-foreground">Scoring</a>
        <span className="text-muted-foreground">·</span>
        <a href="#themes" className="text-muted-foreground hover:text-foreground">Themes</a>
        <span className="text-muted-foreground">·</span>
        <a href="#alerts" className="text-muted-foreground hover:text-foreground">Alerts</a>
        <span className="text-muted-foreground">·</span>
        <a href="#sources" className="text-muted-foreground hover:text-foreground">Sources</a>
        <span className="text-muted-foreground">·</span>
        <a href="#schedule" className="text-muted-foreground hover:text-foreground">Schedule</a>
      </nav>

      <section id="pipeline" className="space-y-4 scroll-mt-8">
        <h2 className="text-2xl font-semibold">The pipeline</h2>
        <p className="text-sm leading-relaxed">
          Every hour, the system pulls fresh news for all the tickers you track. Each
          article gets scored by an AI analyst (Claude Haiku) and stored. The scores
          roll up into per-theme scores you see on the home page. Big swings or
          high-severity articles trigger Telegram alerts. Once a day, Gemini writes a
          narrative briefing summarizing the situation.
        </p>
        <Card>
          <CardContent className="pt-6">
            <pre className="text-xs font-mono overflow-x-auto leading-relaxed">
{`┌──────────────┐    ┌──────────────┐    ┌──────────────┐    ┌──────────────┐
│   Finnhub    │ →  │  Claude AI   │ →  │ Theme scores │ →  │  Telegram +  │
│  Binance     │    │   scoring    │    │  aggregation │    │   calendar   │
└──────────────┘    └──────────────┘    └──────────────┘    └──────────────┘
   hourly             per article         every 5 min        as triggered`}
            </pre>
          </CardContent>
        </Card>
      </section>

      <section id="scoring" className="space-y-4 scroll-mt-8">
        <h2 className="text-2xl font-semibold">How news gets scored</h2>
        <p className="text-sm leading-relaxed">
          For every news article in your universe, Claude Haiku 4.5 returns a
          structured judgment:
        </p>
        <Card>
          <CardContent className="pt-6 space-y-2 text-sm">
            <Row label="Sentiment" value="bullish / bearish / neutral" />
            <Row label="Score" value="-100 to +100 — directional view" />
            <Row label="Severity" value="1 to 10 — how big a news event in absolute terms" />
            <Row label="Impact" value="1 to 10 — how much it could move price next 1–5 days" />
            <Row label="Confidence" value="0.0 to 1.0 — certainty in the assessment" />
          </CardContent>
        </Card>

        <h3 className="text-base font-semibold pt-2">Key behaviors</h3>
        <ul className="text-sm leading-relaxed space-y-2 list-disc pl-5">
          <li>The model defaults to neutral when ambiguous.</li>
          <li>Rumor articles cap confidence at 0.5.</li>
          <li>Macro news affecting whole sectors gets lower per-ticker impact.</li>
          <li>
            The same article is scored once across all tickers it mentions — saves
            cost and prevents double-counting.
          </li>
        </ul>

        <h3 className="text-base font-semibold pt-2">Score → label mapping</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-muted-foreground border-b">
              <tr>
                <th className="text-left py-2">Range</th>
                <th className="text-left py-2">Label</th>
                <th className="text-left py-2">Color</th>
              </tr>
            </thead>
            <tbody>
              <ScoreRow range="+70 to +100" label="Strongly Bullish" colorClass="text-emerald-400" />
              <ScoreRow range="+30 to +69" label="Bullish" colorClass="text-emerald-500" />
              <ScoreRow range="-29 to +29" label="Neutral" colorClass="text-amber-500" />
              <ScoreRow range="-69 to -30" label="Bearish" colorClass="text-red-500" />
              <ScoreRow range="-100 to -70" label="Strongly Bearish" colorClass="text-red-400" />
            </tbody>
          </table>
        </div>
      </section>

      <section id="themes" className="space-y-4 scroll-mt-8">
        <h2 className="text-2xl font-semibold">How theme scores are calculated</h2>
        <p className="text-sm leading-relaxed">
          Plain English: we take the top 10 most-impactful recent news per ticker,
          weight them by severity × impact × confidence × how recent they are, and
          average across the theme&apos;s tickers.
        </p>
        <h3 className="text-base font-semibold pt-2">A few rules that shape the output</h3>
        <ul className="text-sm leading-relaxed space-y-2 list-disc pl-5">
          <li>
            <strong>Recency matters.</strong> Articles decay by half-life: 24h for
            short-term news, 72h for medium-term, 14 days for long-term.
          </li>
          <li>
            <strong>Sparse coverage = no score.</strong> If fewer than 3 tickers in
            a theme have any recent scored news, the theme shows &ldquo;Awaiting
            coverage&rdquo; instead of a misleading number.
          </li>
          <li>
            <strong>Low-confidence news is dropped.</strong> Anything below 0.3
            confidence doesn&apos;t contribute.
          </li>
          <li>
            <strong>Per-ticker scores</strong> show on the index detail page so you
            can see exactly what&apos;s driving the theme.
          </li>
        </ul>
      </section>

      <section id="alerts" className="space-y-4 scroll-mt-8">
        <h2 className="text-2xl font-semibold">What triggers a Telegram alert</h2>
        <p className="text-sm leading-relaxed">Two rules currently fire alerts to your phone:</p>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Score swing</CardTitle>
          </CardHeader>
          <CardContent className="text-sm pt-0">
            Any theme moves <strong>±20 points in an hour</strong>. Catches catalyst
            moves — earnings reactions, M&amp;A, regulatory news that shifts the
            whole sector.
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Major news</CardTitle>
          </CardHeader>
          <CardContent className="text-sm pt-0">
            Any single article that scores{' '}
            <strong>Severity ≥ 8 AND Impact ≥ 7 AND Confidence ≥ 0.7</strong>. The
            &ldquo;you need to know about this&rdquo; stories.
          </CardContent>
        </Card>
        <p className="text-sm text-muted-foreground">
          Both rules respect a 30-minute cooldown per theme/article so you don&apos;t
          get spammed during big news days.
        </p>
      </section>

      <section id="sources" className="space-y-4 scroll-mt-8">
        <h2 className="text-2xl font-semibold">Where the data comes from</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-muted-foreground border-b">
              <tr>
                <th className="text-left py-2">Source</th>
                <th className="text-left py-2">What it provides</th>
                <th className="text-left py-2">Cost</th>
              </tr>
            </thead>
            <tbody className="[&_td]:py-2 [&_td]:border-b">
              <tr><td><strong>Finnhub</strong></td><td>Equity news, earnings calendar, quotes</td><td>Free tier</td></tr>
              <tr><td><strong>Binance</strong></td><td>Crypto prices + 24h change</td><td>Free</td></tr>
              <tr><td><strong>Claude Haiku 4.5</strong></td><td>News scoring</td><td>~$0.001 per article</td></tr>
              <tr><td><strong>Gemini Flash</strong></td><td>Daily briefing</td><td>Free tier</td></tr>
              <tr><td><strong>Inngest</strong></td><td>Background jobs</td><td>Free tier</td></tr>
              <tr><td><strong>Neon Postgres</strong></td><td>Scored news + theme data</td><td>Free tier</td></tr>
              <tr><td><strong>MongoDB Atlas</strong></td><td>Auth (from Signalist)</td><td>Free tier</td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <section id="schedule" className="space-y-4 scroll-mt-8">
        <h2 className="text-2xl font-semibold">Update schedule</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-muted-foreground border-b">
              <tr>
                <th className="text-left py-2">What</th>
                <th className="text-left py-2">When</th>
              </tr>
            </thead>
            <tbody className="[&_td]:py-2 [&_td]:border-b">
              <tr><td>News poll</td><td>Every hour at :00</td></tr>
              <tr><td>News scoring</td><td>Triggered by each new article (event-driven)</td></tr>
              <tr><td>Theme score recompute</td><td>Every 5 min + after every score-news run</td></tr>
              <tr><td>Alert check</td><td>Every 15 minutes</td></tr>
              <tr><td>Daily brief generation</td><td>11:00 UTC (7:00 ET pre-market)</td></tr>
              <tr><td>Calendar feed</td><td>On-demand when polled by Google Calendar</td></tr>
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-4">
      <span className="w-28 text-muted-foreground">{label}</span>
      <span>{value}</span>
    </div>
  );
}

function ScoreRow({
  range,
  label,
  colorClass,
}: {
  range: string;
  label: string;
  colorClass: string;
}) {
  return (
    <tr className="border-b">
      <td className="py-2 font-mono text-xs">{range}</td>
      <td className={`py-2 font-medium ${colorClass}`}>{label}</td>
      <td className="py-2 text-muted-foreground text-xs">{colorClass.replace('text-', '')}</td>
    </tr>
  );
}
