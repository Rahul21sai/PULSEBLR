import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/api-auth';
import connectDB from '@/lib/mongodb';
import Event from '@/lib/models/Event';
import { managedEventFilter, MANAGED_EVENTS_PAGE_SIZE, MAX_EVENT_SEARCH_LENGTH, MIN_SEARCH_CHARS } from '@/lib/admin/event-list';
import { isObjectIdLike } from '@/lib/person-types';
import { errorLogLine } from '@/lib/http/errors';

export async function GET(request: NextRequest) {
  const gate = await requireAdmin();
  if ('response' in gate) return gate.response;

  const params = request.nextUrl.searchParams;
  const eventId = params.get('eventId');
  const scope = params.get('scope') ?? 'tech';
  const q = params.get('q')?.trim() ?? '';
  const requestedPage = Number(params.get('page') ?? 1);
  if (scope !== 'tech' && scope !== 'other' && scope !== 'all') {
    return NextResponse.json({ error: 'Choose a valid event filter.' }, { status: 400 });
  }
  if (eventId !== null && !isObjectIdLike(eventId)) {
    return NextResponse.json({ error: 'Invalid event ID.' }, { status: 400 });
  }
  if ((q && q.length < MIN_SEARCH_CHARS) || q.length > MAX_EVENT_SEARCH_LENGTH) {
    return NextResponse.json({ error: 'Enter a search between 2 and 160 characters.' }, { status: 400 });
  }
  if (!Number.isSafeInteger(requestedPage) || requestedPage < 1) {
    return NextResponse.json({ error: 'Invalid page number.' }, { status: 400 });
  }

  try {
    await connectDB();
    const filter = managedEventFilter(scope, q, eventId);
    const total = await Event.countDocuments(filter);
    const pageSize = MANAGED_EVENTS_PAGE_SIZE;
    // Edits and removals can empty the last page while the operator is on it.
    const page = Math.min(requestedPage, Math.max(1, Math.ceil(total / pageSize)));
    const events = total ? await Event.find(filter)
      .select('title startDateTime venue organizer source isTechEvent category connectionScore spotlightAt')
      .sort({ startDateTime: 1, _id: 1 })
      .skip((page - 1) * pageSize)
      .limit(pageSize)
      .lean() : [];
    return NextResponse.json({ events, total, page, pageSize }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    console.error('Admin event list failed:', errorLogLine(error));
    return NextResponse.json({ error: 'Could not load the event list.' }, { status: 500 });
  }
}
