const REQUIRED = [
  'DATABASE_URL',
  'MONGODB_URI',
  'ANTHROPIC_API_KEY',
  'GEMINI_API_KEY',
  'FINNHUB_API_KEY',
] as const;

export function validateRequiredEnv(): void {
  const missing = REQUIRED.filter((k) => !process.env[k]);
  if (missing.length > 0) {
    console.error(`[startup] Missing required env vars: ${missing.join(', ')}`);
    if (process.env.NODE_ENV === 'production') {
      throw new Error(`Cannot start: missing env vars: ${missing.join(', ')}`);
    }
  }
}
