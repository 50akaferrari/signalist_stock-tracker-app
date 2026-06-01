'use client';

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const isDbError =
    error.message.includes('fetch failed') ||
    error.message.includes('connecting to database');

  return (
    <main className="container mx-auto py-16 max-w-md text-center space-y-4">
      <h2 className="text-xl font-semibold">Something went wrong</h2>
      <p className="text-sm text-muted-foreground">
        {isDbError
          ? "Couldn't reach the database. This usually clears in a moment."
          : 'Unexpected error.'}
      </p>
      <button
        onClick={() => reset()}
        className="rounded-md bg-foreground text-background px-4 py-2 text-sm font-medium hover:opacity-90"
      >
        Try again
      </button>
    </main>
  );
}
