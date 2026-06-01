/**
 * lib/inngest/article-hash.ts
 *
 * Deterministic article identity for dedup across poll-news and score-news.
 * Must produce identical output for the same article in both functions —
 * any drift breaks the UNIQUE-constraint dedup contract on scored_news.
 */

import crypto from 'node:crypto';

function normalizeHeadline(headline: string): string {
  return headline.toLowerCase().replace(/[^\w\s]/g, '').trim();
}

export function articleHash(headline: string, source: string, publishedIso: string): string {
  const norm = normalizeHeadline(headline);
  const dateOnly = publishedIso.slice(0, 10);
  return crypto
    .createHash('sha256')
    .update(`${norm}|${source.toLowerCase()}|${dateOnly}`)
    .digest('hex');
}
