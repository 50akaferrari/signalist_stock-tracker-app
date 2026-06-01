import { NextRequest, NextResponse } from 'next/server';
import { assembleCalendarEvents } from '@/lib/calendar/events';
import { buildIcs } from '@/lib/calendar/ics-builder';

const FEED_TOKEN = process.env.CALENDAR_FEED_TOKEN ?? '';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  if (!FEED_TOKEN) {
    return new NextResponse('Calendar feed not configured', { status: 503 });
  }
  const { token } = await params;
  if (token !== FEED_TOKEN) {
    return new NextResponse('Not found', { status: 404 });
  }

  try {
    const events = await assembleCalendarEvents();
    const ics = buildIcs(events);

    return new NextResponse(ics, {
      status: 200,
      headers: {
        'Content-Type': 'text/calendar; charset=utf-8',
        'Content-Disposition': 'inline; filename="news-dashboard.ics"',
        'Cache-Control': 'public, max-age=1800, s-maxage=1800',
      },
    });
  } catch (err) {
    console.error('[calendar] feed error:', err);
    return new NextResponse('Internal error', { status: 500 });
  }
}
