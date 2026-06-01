import Link from 'next/link';
import { listThemesWithScores, getTopNewsForTheme } from '@/db/queries';
import { ThemeCard } from '@/components/ThemeCard';
import { DailyBriefing } from '@/components/DailyBriefing';
import { LastUpdatedBadge } from '@/components/LastUpdatedBadge';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const themesWithScores = await listThemesWithScores();

  const newsByTheme = await Promise.all(
    themesWithScores.map(async (t) => ({
      themeId: t.id,
      news: await getTopNewsForTheme(t.id, 3),
    }))
  );

  const lastUpdated = themesWithScores.reduce<Date | null>((acc, t) => {
    if (!t.computed_at) return acc;
    if (!acc || t.computed_at > acc) return t.computed_at;
    return acc;
  }, null);

  return (
    <main className="container mx-auto py-8 space-y-8">
      <DailyBriefing />

      <section>
        <div className="flex items-baseline justify-between mb-4">
          <h2 className="text-xl font-semibold">Themes</h2>
          <div className="flex items-center gap-3">
            <LastUpdatedBadge ts={lastUpdated} />
            <Link href="/how-it-works" className="text-sm text-muted-foreground hover:text-foreground">
              How it works
            </Link>
            <Link href="/settings" className="text-sm text-muted-foreground hover:text-foreground">
              Settings
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {themesWithScores.map((t) => {
            const news = newsByTheme.find((n) => n.themeId === t.id)?.news ?? [];
            return (
              <ThemeCard
                key={t.id}
                name={t.name}
                slug={t.slug}
                score={t.score}
                coverage={t.coverage}
                tickerCount={t.tickerCount}
                topNews={news}
              />
            );
          })}
        </div>
      </section>
    </main>
  );
}
