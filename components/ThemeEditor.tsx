'use client';

import { useState, useTransition } from 'react';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Badge } from '@/components/ui/badge';
import {
  addTickerAction,
  removeTickerAction,
  deleteThemeAction,
  updateThemeAction,
} from '@/app/(root)/settings/actions';

interface ThemeEditorProps {
  theme: {
    id: string;
    name: string;
    slug: string;
    description: string | null;
    tickers: string[];
  };
}

export function ThemeEditor({ theme }: ThemeEditorProps) {
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [newTicker, setNewTicker] = useState('');
  const [nameDraft, setNameDraft] = useState(theme.name);
  const [descDraft, setDescDraft] = useState(theme.description ?? '');
  const [error, setError] = useState<string | null>(null);

  function handleAddTicker(e: React.FormEvent) {
    e.preventDefault();
    if (!newTicker.trim()) return;
    setError(null);
    startTransition(async () => {
      const result = await addTickerAction(theme.id, newTicker);
      if (result && 'error' in result && result.error) {
        setError(result.error);
        return;
      }
      setNewTicker('');
    });
  }

  function handleRemoveTicker(ticker: string) {
    startTransition(async () => {
      await removeTickerAction(theme.id, ticker);
    });
  }

  function handleSaveEdit() {
    setError(null);
    startTransition(async () => {
      const patch: { name?: string; description?: string | null } = {};
      if (nameDraft.trim() !== theme.name) patch.name = nameDraft.trim();
      const trimmedDesc = descDraft.trim() || null;
      if (trimmedDesc !== theme.description) patch.description = trimmedDesc;

      if (Object.keys(patch).length === 0) {
        setEditing(false);
        return;
      }

      const result = await updateThemeAction(theme.id, patch);
      if (result && 'error' in result && result.error) {
        setError(result.error);
        return;
      }
      setEditing(false);
    });
  }

  function handleCancelEdit() {
    setNameDraft(theme.name);
    setDescDraft(theme.description ?? '');
    setEditing(false);
    setError(null);
  }

  function handleDelete() {
    startTransition(async () => {
      await deleteThemeAction(theme.id);
    });
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1 space-y-2">
            {editing ? (
              <Input
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                maxLength={50}
                placeholder="Theme name"
                className="font-semibold"
                disabled={pending}
              />
            ) : (
              <h3 className="text-lg font-semibold uppercase tracking-wide">{theme.name}</h3>
            )}
            {editing ? (
              <Input
                value={descDraft}
                onChange={(e) => setDescDraft(e.target.value)}
                maxLength={200}
                placeholder="Description (optional)"
                disabled={pending}
              />
            ) : (
              <p className="text-sm text-muted-foreground">
                {theme.description || <span className="italic text-muted-foreground/60">No description</span>}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {editing ? (
              <>
                <Button size="sm" variant="ghost" onClick={handleCancelEdit} disabled={pending}>
                  Cancel
                </Button>
                <Button size="sm" onClick={handleSaveEdit} disabled={pending}>
                  Save
                </Button>
              </>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => setEditing(true)} disabled={pending}>
                Edit
              </Button>
            )}
            {confirmingDelete ? (
              <>
                <Button size="sm" variant="ghost" onClick={() => setConfirmingDelete(false)} disabled={pending}>
                  Cancel
                </Button>
                <Button size="sm" variant="destructive" onClick={handleDelete} disabled={pending}>
                  Confirm delete
                </Button>
              </>
            ) : (
              <Button
                size="sm"
                variant="ghost"
                className="text-red-500 hover:text-red-600"
                onClick={() => setConfirmingDelete(true)}
                disabled={pending || editing}
              >
                Delete
              </Button>
            )}
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        <Separator />

        <div>
          <p className="text-xs text-muted-foreground mb-2">Tickers ({theme.tickers.length})</p>
          {theme.tickers.length === 0 ? (
            <p className="text-sm text-muted-foreground italic">No tickers yet. Add one below.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {theme.tickers.map((t) => (
                <Badge key={t} variant="secondary" className="font-mono gap-1 pr-1">
                  {t}
                  <button
                    onClick={() => handleRemoveTicker(t)}
                    disabled={pending}
                    aria-label={`Remove ${t}`}
                    className="ml-0.5 rounded-sm hover:bg-muted-foreground/20 px-1 text-muted-foreground hover:text-foreground transition-colors"
                  >
                    ×
                  </button>
                </Badge>
              ))}
            </div>
          )}
        </div>

        <form onSubmit={handleAddTicker} className="flex items-center gap-2">
          <Input
            value={newTicker}
            onChange={(e) => setNewTicker(e.target.value.toUpperCase())}
            placeholder="Add ticker (e.g. ABCD)"
            maxLength={10}
            className="max-w-[200px] font-mono"
            disabled={pending}
          />
          <Button type="submit" size="sm" disabled={pending || !newTicker.trim()}>
            Add
          </Button>
        </form>

        {error && <p className="text-sm text-red-500">{error}</p>}
      </CardContent>
    </Card>
  );
}
