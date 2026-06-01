export function fmtPrice(p: number | null): string {
  if (p === null) return '—';
  return `$${p.toFixed(2)}`;
}

export function fmtChange(pct: number | null): { text: string; positive: boolean | null } {
  if (pct === null) return { text: '—', positive: null };
  const sign = pct >= 0 ? '+' : '';
  return { text: `${sign}${pct.toFixed(2)}%`, positive: pct >= 0 };
}

export function fmtMarketCap(mcapMillions: number | null): string {
  if (mcapMillions === null || mcapMillions === 0) return '—';
  if (mcapMillions >= 1_000_000) return `$${(mcapMillions / 1_000_000).toFixed(1)}T`;
  if (mcapMillions >= 1_000) return `$${(mcapMillions / 1_000).toFixed(1)}B`;
  return `$${mcapMillions.toFixed(0)}M`;
}
