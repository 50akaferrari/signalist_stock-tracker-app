import { config } from 'dotenv';
config({ path: '.env.local' });

async function main() {
  console.log('NODE_ENV =', process.env.NODE_ENV);
  console.log('INNGEST_DEV =', process.env.INNGEST_DEV ?? '(unset)');
  console.log('INNGEST_EVENT_KEY =', process.env.INNGEST_EVENT_KEY ? '<set>' : '(unset)');

  // Force dev mode so the client matches what Next dev would produce
  (process.env as Record<string, string>).NODE_ENV = 'development';

  const { inngest } = await import('../lib/inngest/client');
  try {
    const r = await inngest.send({ name: 'manual/aggregate-scores', data: {} });
    console.log('OK:', JSON.stringify(r));
  } catch (err: any) {
    console.error('FAIL:', err?.message || err);
    process.exit(1);
  }
}
main();
