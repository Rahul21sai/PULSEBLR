import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import { searchEventChat } from '@/lib/events/event-chat';
import { buildEventFilter } from '@/lib/events/query';
import { toFeedEvents } from '@/lib/events/serialize';
import { startTimeKnown } from '@/lib/events/time-known';
import { errorLogLine, routeFailure } from '@/lib/http/errors';
import Event from '@/lib/models/Event';
import connectDB from '@/lib/mongodb';

const headers = { 'Cache-Control': 'private, no-store' };
const searchFields = [
  '_id', 'title', 'source', 'startDateTime', 'dateOnlyStart', 'endDateTime', 'tags', 'category',
  'isTechEvent', 'registrationDeadline', 'soldOut', 'companies', 'organizer', 'connectionScore',
  'attendeeCount', 'area', 'address', 'venue', 'city', 'lat', 'lng', 'format', 'isFree', 'tier',
].join(' ');

export async function POST(request: Request) {
  const gate = await requireUser();
  if ('response' in gate) return gate.response;

  const body = await request.json().catch(() => null);
  const messages: unknown = body?.messages;
  if (!Array.isArray(messages) || !messages.length || messages.length > 10 ||
      !messages.every(text => typeof text === 'string' && text.trim() && text.length <= 240)) {
    return NextResponse.json({ error: 'Send up to ten questions of 1–240 characters each.' }, { status: 400, headers });
  }

  try {
    await connectDB();
    const now = new Date();
    // Search the same shared listings as the directory. No private submissions,
    // chat storage or third-party inference. User text never becomes a DB query.
    const rows = await Event.find(buildEventFilter({ techOnly: true, includeOngoing: true }, null, now))
      .select(searchFields).sort({ startDateTime: 1, _id: 1 }).limit(500).maxTimeMS(5000).lean();
    const { reply, suggestions, events } = searchEventChat(toFeedEvents(rows), messages, now);
    return NextResponse.json({
      reply, suggestions,
      events: events.map(event => ({
        _id: event._id, title: event.title, startDateTime: event.startDateTime, endDateTime: event.endDateTime,
        venue: event.venue, area: event.area, dateOnlyStart: !startTimeKnown(event),
      })),
    }, { headers });
  } catch (error) {
    console.error('Event search failed:', errorLogLine(error));
    const failure = routeFailure(error, 'Could not search events');
    return NextResponse.json(failure.body, { status: failure.status, headers });
  }
}
