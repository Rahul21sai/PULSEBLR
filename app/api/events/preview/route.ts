import { NextResponse } from 'next/server';
import connectDB from '@/lib/mongodb';
import Event from '@/lib/models/Event';
import { buildEventFilter } from '@/lib/events/query';
import { previewPicks } from '@/lib/guest-preview/picks';
import { countGuestPreviewLoad } from '@/lib/guest-preview/metrics';
import { errorLogLine, routeFailure } from '@/lib/http/errors';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await connectDB();
    // Both requests use the same time window. Guest-supplied filters and pagination
    // cannot rotate the picks or change the count.
    const filter = buildEventFilter({ techOnly: true, includeOngoing: true }, null);
    const [picks, total] = await Promise.all([previewPicks(filter), Event.countDocuments(filter)]);
    await countGuestPreviewLoad();
    return NextResponse.json(
      { events: picks, total },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    console.error('Event preview error:', errorLogLine(error));
    const failure = routeFailure(error, 'Failed to load featured events');
    return NextResponse.json(failure.body, { status: failure.status });
  }
}
