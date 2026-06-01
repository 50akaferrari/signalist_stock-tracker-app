'use client';

import { useState, useTransition } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { createThemeAction } from '@/app/(root)/settings/actions';

export function CreateThemeForm() {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  async function handleSubmit(formData: FormData) {
    setError(null);
    startTransition(async () => {
      const result = await createThemeAction(formData);
      if (result && 'error' in result && result.error) {
        setError(result.error);
        return;
      }
      // Reset the form via DOM (Server Action returned void on success)
      const formEl = document.getElementById('create-theme-form') as HTMLFormElement | null;
      formEl?.reset();
    });
  }

  return (
    <Card>
      <CardContent className="pt-6">
        <form id="create-theme-form" action={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Input
              name="name"
              placeholder="Theme name (e.g. Quantum Computing)"
              maxLength={50}
              required
              disabled={pending}
            />
            <Input
              name="description"
              placeholder="Description (optional)"
              maxLength={200}
              disabled={pending}
            />
          </div>
          <div className="flex items-center justify-between gap-3">
            {error ? (
              <p className="text-sm text-red-500">{error}</p>
            ) : (
              <span className="text-xs text-muted-foreground">Tickers are added after creation.</span>
            )}
            <Button type="submit" disabled={pending}>
              {pending ? 'Creating…' : 'Create'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
