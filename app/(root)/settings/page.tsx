import Link from 'next/link';
import { listThemesWithTickers } from '@/db/queries';
import { CreateThemeForm } from '@/components/CreateThemeForm';
import { ThemeEditor } from '@/components/ThemeEditor';
import { Separator } from '@/components/ui/separator';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  const themes = await listThemesWithTickers();

  return (
    <main className="container mx-auto py-8 space-y-8 max-w-4xl">
      <div>
        <Link href="/" className="text-sm text-muted-foreground hover:text-foreground">
          ← Back to dashboard
        </Link>
      </div>

      <header className="space-y-2">
        <h1 className="text-3xl font-bold">Themes</h1>
        <p className="text-sm text-muted-foreground">
          Manage your custom indexes. Changes update the dashboard immediately.
        </p>
      </header>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold">Create new theme</h2>
        <CreateThemeForm />
      </section>

      <Separator />

      <section className="space-y-6">
        {themes.length === 0 ? (
          <p className="text-sm text-muted-foreground italic">No themes yet. Create one above.</p>
        ) : (
          themes.map((theme) => <ThemeEditor key={theme.id} theme={theme} />)
        )}
      </section>
    </main>
  );
}
