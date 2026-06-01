# UI Spec — Settings Page (Theme CRUD)

Route: `/settings`. The "manage your indexes" page. Lets you create themes, add/remove tickers, delete themes.

---

## Layout

```
┌────────────────────────────────────────────────────────────────────────┐
│  ← Back to dashboard                                                   │
├────────────────────────────────────────────────────────────────────────┤
│                                                                        │
│  Themes                                                                │
│  Manage your custom indexes. Changes update the dashboard immediately. │
│                                                                        │
├────────────────────────────────────────────────────────────────────────┤
│  + Create new theme                                                    │
│  ──────────────────                                                    │
│  [Name: ........................]  [Description (optional): ........]  │
│                                                  [Create]              │
├────────────────────────────────────────────────────────────────────────┤
│                                                                        │
│  AI                                                       [Delete]     │
│  ────────────────────────────────                                      │
│  Description: Mega-cap AI plays              [Edit]                    │
│  Tickers (7):                                                          │
│    NVDA  ×    MSFT  ×    GOOGL  ×    META  ×    PLTR  ×                │
│    AVGO  ×    AMD   ×                                                  │
│  Add ticker: [.....] [Add]                                             │
│                                                                        │
├────────────────────────────────────────────────────────────────────────┤
│                                                                        │
│  DEFENSE                                                  [Delete]     │
│  ────────────────────────────────                                      │
│  Description: US defense primes              [Edit]                    │
│  Tickers (5):                                                          │
│    LMT  ×    RTX  ×    NOC  ×    GD  ×    BA  ×                        │
│  Add ticker: [.....] [Add]                                             │
│                                                                        │
├────────────────────────────────────────────────────────────────────────┤
│  [... rest of themes ...]                                              │
└────────────────────────────────────────────────────────────────────────┘
```

---

## Components

### `ThemeEditor` (Client Component)

**File:** `components/ThemeEditor.tsx`

One per theme. Handles:
- Display name + description
- List of tickers with × button each
- Add ticker input
- Delete theme button (with confirmation)
- Edit name/description button

State:
- `isEditing: boolean` for inline name/description edit
- `newTicker: string` for the add input

Props:
```ts
interface ThemeEditorProps {
  theme: {
    id: string;
    name: string;
    slug: string;
    description: string | null;
    tickers: string[];
  };
}
```

### `CreateThemeForm` (Client Component)

**File:** `components/CreateThemeForm.tsx`

Two inputs (name, description) + submit. Calls `createThemeAction`.

---

## Server Actions

**File:** `app/(root)/settings/actions.ts`

All mutations go through Server Actions. Pattern:

```ts
"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  createTheme,
  deleteTheme,
  updateTheme,
  addTickerToTheme,
  removeTickerFromTheme,
} from "@/db/queries";
import { inngest } from "@/lib/inngest/client";

function slugify(name: string): string {
  return name.toLowerCase().trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function normalizeTicker(t: string): string {
  return t.trim().toUpperCase().replace(/\s+/g, "");
}

export async function createThemeAction(formData: FormData) {
  const name = String(formData.get("name") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim() || null;
  if (!name) return { error: "Name is required" };

  const slug = slugify(name);
  if (!slug) return { error: "Name must contain alphanumeric characters" };

  await createTheme({ name, slug, description });

  // Kick off aggregation so the new theme appears with whatever existing news matches
  await inngest.send({ name: "manual/aggregate-scores", data: {} });

  revalidatePath("/settings");
  revalidatePath("/");
}

export async function deleteThemeAction(themeId: string) {
  await deleteTheme(themeId);
  revalidatePath("/settings");
  revalidatePath("/");
}

export async function updateThemeAction(
  themeId: string,
  patch: { name?: string; description?: string | null }
) {
  await updateTheme(themeId, patch);
  revalidatePath("/settings");
  revalidatePath("/");
}

export async function addTickerAction(themeId: string, rawTicker: string) {
  const ticker = normalizeTicker(rawTicker);
  if (!ticker) return { error: "Ticker required" };
  if (!/^[A-Z0-9.\-]{1,10}$/.test(ticker)) {
    return { error: "Invalid ticker format" };
  }

  await addTickerToTheme(themeId, ticker, 1.0);

  // Trigger a poll for the new ticker + aggregate
  await inngest.send([
    { name: "manual/poll-news", data: { onlyTickers: [ticker] } },  // poll-news doesn't read this yet but we'll wire it
    { name: "manual/aggregate-scores", data: {} },
  ]);

  revalidatePath("/settings");
  revalidatePath("/");
}

export async function removeTickerAction(themeId: string, ticker: string) {
  await removeTickerFromTheme(themeId, normalizeTicker(ticker));

  await inngest.send({ name: "manual/aggregate-scores", data: {} });

  revalidatePath("/settings");
  revalidatePath("/");
}
```

---

## New DB queries

Add to `db/queries.ts`:

```ts
export async function listThemesWithTickers(): Promise<Array<{
  id: string;
  name: string;
  slug: string;
  description: string | null;
  tickers: string[];
}>> {
  const rows = await sql`
    SELECT
      t.id, t.name, t.slug, t.description,
      COALESCE(
        ARRAY_AGG(tt.ticker ORDER BY tt.added_at) FILTER (WHERE tt.ticker IS NOT NULL),
        ARRAY[]::text[]
      ) AS tickers
    FROM themes t
    LEFT JOIN theme_tickers tt ON tt.theme_id = t.id
    GROUP BY t.id, t.name, t.slug, t.description
    ORDER BY t.name
  `;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    slug: r.slug,
    description: r.description,
    tickers: r.tickers ?? [],
  }));
}

export async function createTheme(args: {
  name: string;
  slug: string;
  description: string | null;
}): Promise<string> {
  const rows = await sql`
    INSERT INTO themes (name, slug, description)
    VALUES (${args.name}, ${args.slug}, ${args.description})
    ON CONFLICT (slug) DO NOTHING
    RETURNING id
  `;
  return rows[0]?.id ?? null;
}

export async function deleteTheme(id: string): Promise<void> {
  await sql`DELETE FROM themes WHERE id = ${id}`;
  // ON DELETE CASCADE handles theme_tickers, theme_scores, alert_rules
}

export async function updateTheme(
  id: string,
  patch: { name?: string; description?: string | null }
): Promise<void> {
  if (patch.name !== undefined && patch.description !== undefined) {
    await sql`UPDATE themes SET name = ${patch.name}, description = ${patch.description}, updated_at = NOW() WHERE id = ${id}`;
  } else if (patch.name !== undefined) {
    await sql`UPDATE themes SET name = ${patch.name}, updated_at = NOW() WHERE id = ${id}`;
  } else if (patch.description !== undefined) {
    await sql`UPDATE themes SET description = ${patch.description}, updated_at = NOW() WHERE id = ${id}`;
  }
}

export async function addTickerToTheme(themeId: string, ticker: string, weight: number = 1.0): Promise<void> {
  await sql`
    INSERT INTO theme_tickers (theme_id, ticker, weight)
    VALUES (${themeId}, ${ticker}, ${weight})
    ON CONFLICT (theme_id, ticker) DO NOTHING
  `;
}

export async function removeTickerFromTheme(themeId: string, ticker: string): Promise<void> {
  await sql`DELETE FROM theme_tickers WHERE theme_id = ${themeId} AND ticker = ${ticker}`;
}
```

---

## Page implementation

**File:** `app/(root)/settings/page.tsx`

```ts
import { listThemesWithTickers } from "@/db/queries";
import { CreateThemeForm } from "@/components/CreateThemeForm";
import { ThemeEditor } from "@/components/ThemeEditor";
import { Separator } from "@/components/ui/separator";
import Link from "next/link";

export const dynamic = "force-dynamic";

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
        {themes.map((theme) => (
          <ThemeEditor key={theme.id} theme={theme} />
        ))}
      </section>
    </main>
  );
}
```

---

## Add navigation link from home

**File:** `app/(root)/page.tsx` — add a `/settings` link in the header area.

```tsx
<div className="flex items-center justify-between">
  <h2 className="text-xl font-semibold">Themes</h2>
  <div className="flex items-center gap-3">
    <LastUpdatedBadge ts={lastUpdated} />
    <Link href="/settings" className="text-sm text-muted-foreground hover:text-foreground">
      Settings
    </Link>
  </div>
</div>
```

---

## Validation rules

| Field | Rule |
|---|---|
| Theme name | Non-empty, max 50 chars |
| Slug | Auto-derived from name, must be unique |
| Description | Optional, max 200 chars |
| Ticker | Uppercase, 1-10 chars, `[A-Z0-9.\-]` only |
| Ticker dedup | Silent (already in theme = no-op via ON CONFLICT) |
| Theme dedup | Returns null id if slug conflict, show inline error |

---

## What NOT to do in v1

- ❌ Bulk import of tickers (CSV paste etc.) — v1.1
- ❌ Ticker validation against Finnhub (does the ticker exist?) — would add latency
- ❌ Reorder tickers within a theme — they're displayed in `added_at` order
- ❌ Per-ticker weight UI — schema supports it, UI doesn't expose. Default 1.0
- ❌ Duplicate theme by name — slugs are unique
- ❌ Soft delete / archive — hard delete with CASCADE

---

## Behaviour after mutations

| Action | Side effect |
|---|---|
| Create theme | Fires `manual/aggregate-scores` (so theme appears in dashboard immediately with whatever scored news already exists for its tickers) |
| Add ticker | Fires `manual/poll-news` + `manual/aggregate-scores` (so news for the new ticker gets fetched soon) |
| Remove ticker | Fires `manual/aggregate-scores` (theme score recomputes without the removed ticker) |
| Delete theme | Just deletes — CASCADE handles the rest |
| Rename theme | Just updates — slug stays the same to keep URLs stable |

**Note:** `manual/poll-news` doesn't currently filter by ticker — it polls everything. For now, this is fine (the new ticker gets included naturally on next hourly poll). Adding an `onlyTickers` filter is a v1.1 polish.
