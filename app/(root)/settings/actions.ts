'use server';

import { revalidatePath } from 'next/cache';
import {
  createTheme,
  deleteTheme,
  updateTheme,
  addTickerToTheme,
  removeTickerFromTheme,
} from '@/db/queries';
import { inngest } from '@/lib/inngest/client';

async function safeSend(...args: Parameters<typeof inngest.send>) {
  try {
    await inngest.send(...args);
  } catch (err) {
    console.error('[settings] Inngest send failed (action completed):', err);
  }
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function normalizeTicker(t: string): string {
  return t.trim().toUpperCase().replace(/\s+/g, '');
}

export async function createThemeAction(formData: FormData): Promise<{ error?: string } | void> {
  const name = String(formData.get('name') ?? '').trim();
  const description = String(formData.get('description') ?? '').trim() || null;
  if (!name) return { error: 'Name is required' };
  if (name.length > 50) return { error: 'Name must be 50 characters or less' };
  if (description && description.length > 200) {
    return { error: 'Description must be 200 characters or less' };
  }

  const slug = slugify(name);
  if (!slug) return { error: 'Name must contain alphanumeric characters' };

  const id = await createTheme({ name, slug, description });
  if (!id) return { error: 'A theme with that name already exists' };

  await safeSend({ name: 'manual/aggregate-scores', data: {} });

  revalidatePath('/settings');
  revalidatePath('/');
}

export async function deleteThemeAction(themeId: string): Promise<void> {
  await deleteTheme(themeId);
  revalidatePath('/settings');
  revalidatePath('/');
}

export async function updateThemeAction(
  themeId: string,
  patch: { name?: string; description?: string | null }
): Promise<{ error?: string } | void> {
  if (patch.name !== undefined) {
    const trimmed = patch.name.trim();
    if (!trimmed) return { error: 'Name is required' };
    if (trimmed.length > 50) return { error: 'Name must be 50 characters or less' };
    patch.name = trimmed;
  }
  if (patch.description !== undefined && patch.description !== null) {
    if (patch.description.length > 200) {
      return { error: 'Description must be 200 characters or less' };
    }
  }

  await updateTheme(themeId, patch);
  revalidatePath('/settings');
  revalidatePath('/');
}

export async function addTickerAction(themeId: string, rawTicker: string): Promise<{ error?: string } | void> {
  const ticker = normalizeTicker(rawTicker);
  if (!ticker) return { error: 'Ticker required' };
  if (!/^[A-Z0-9.\-]{1,10}$/.test(ticker)) {
    return { error: 'Invalid ticker format' };
  }

  await addTickerToTheme(themeId, ticker, 1.0);

  // poll-news doesn't yet filter by ticker — onlyTickers is for v1.1
  await safeSend([
    { name: 'manual/poll-news', data: { onlyTickers: [ticker] } },
    { name: 'manual/aggregate-scores', data: {} },
  ]);

  revalidatePath('/settings');
  revalidatePath('/');
}

export async function removeTickerAction(themeId: string, ticker: string): Promise<void> {
  await removeTickerFromTheme(themeId, normalizeTicker(ticker));
  await safeSend({ name: 'manual/aggregate-scores', data: {} });
  revalidatePath('/settings');
  revalidatePath('/');
}
