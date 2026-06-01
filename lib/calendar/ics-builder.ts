import type { CalendarEvent } from './events';

function fmtDt(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    d.getUTCFullYear() +
    pad(d.getUTCMonth() + 1) +
    pad(d.getUTCDate()) +
    'T' +
    pad(d.getUTCHours()) +
    pad(d.getUTCMinutes()) +
    pad(d.getUTCSeconds()) +
    'Z'
  );
}

function escape(s: string): string {
  return s
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function fold(line: string): string {
  if (line.length <= 75) return line;
  const parts: string[] = [];
  for (let i = 0; i < line.length; i += 73) {
    parts.push((i === 0 ? '' : ' ') + line.slice(i, i + 73));
  }
  return parts.join('\r\n');
}

export function buildIcs(events: CalendarEvent[]): string {
  const now = fmtDt(new Date());
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//News Dashboard//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:News Dashboard',
    'X-WR-CALDESC:Earnings + market-moving events',
    'REFRESH-INTERVAL;VALUE=DURATION:PT6H',
    'X-PUBLISHED-TTL:PT6H',
  ];

  for (const e of events) {
    lines.push('BEGIN:VEVENT');
    lines.push(fold(`UID:${e.uid}@news-dashboard`));
    lines.push(`DTSTAMP:${now}`);
    lines.push(`DTSTART:${fmtDt(e.start)}`);
    lines.push(`DTEND:${fmtDt(e.end)}`);
    lines.push(fold(`SUMMARY:${escape(e.title)}`));
    lines.push(fold(`DESCRIPTION:${escape(e.description)}`));
    lines.push(fold(`URL:${escape(e.url)}`));
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}
