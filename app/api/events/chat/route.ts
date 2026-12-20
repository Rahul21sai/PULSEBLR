import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import { chatIntent, searchEventChat, type ChatIntent } from '@/lib/events/event-chat';
import { interpretEventQuestion } from '@/lib/events/event-chat-ai';
import { buildEventFilter } from '@/lib/events/query';
import { availableRegistrationFilter } from '@/lib/events/registration';
import { toFeedEvents } from '@/lib/events/serialize';
import { startTimeKnown } from '@/lib/events/time-known';
import { errorLogLine, routeFailure } from '@/lib/http/errors';
import Event from '@/lib/models/Event';
import connectDB from '@/lib/mongodb';
import { rateLimit } from '@/lib/security/rate-limit';

// Includes the event query (up to 5s) before the shared 20s gateway deadline.
export const maxDuration = 30;

const headers = { 'Cache-Control': 'private, no-store' };
const searchFields = [
  '_id', 'title', 'source', 'startDateTime', 'dateOnlyStart', 'endDateTime', 'tags', 'category',
  'isTechEvent', 'registrationDeadline', 'soldOut', 'companies', 'organizer', 'connectionScore',
  'attendeeCount', 'area', 'address', 'venue', 'city', 'lat', 'lng', 'format', 'isFree', 'hasFood', 'tier',
].join(' ');

export async function POST(request: Request) {
  const gate = await requireUser();
  if ('response' in gate) return gate.response;

  if (Number(request.headers.get('content-length')) > 16_384) {
    return NextResponse.json({ error: 'Chat request too large.' }, { status: 413, headers });
  }
  const body = await request.json().catch(() => null);
  const messages: unknown = body?.messages;
  if (!Array.isArray(messages) || !messages.length || messages.length > 10 ||
      (body.ai !== undefined && typeof body.ai !== 'boolean') ||
      (body.allowFallback !== undefined && typeof body.allowFallback !== 'boolean') ||
      (body.ai && request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') ||
      !messages.every(text => typeof text === 'string' && text.trim() && text.length <= 240)) {
    return NextResponse.json({ error: 'Send up to ten questions of 1–240 characters each.' }, { status: 400, headers });
  }
  const prior = body.intents === undefined ? Array(messages.length - 1).fill(null) : body.intents;
  const intents: (ChatIntent | null)[] = [];
  if (!Array.isArray(prior) || prior.length !== messages.length - 1) {
    return NextResponse.json({ error: 'Invalid search history.' }, { status: 400, headers });
  }
  for (const [index, value] of prior.entries()) {
    const intent = chatIntent(value, messages[index]);
    if (value !== null && !intent) {
      return NextResponse.json({ error: 'Invalid search filters.' }, { status: 400, headers });
    }
    intents.push(intent);
  }
  const budget = rateLimit('chat:' + gate.userId, { limit: 24, windowMs: 60_000 });
  if (!budget.ok) return NextResponse.json({ error: 'Please pause before searching again.' }, {
    status: 429, headers: { ...headers, 'Retry-After': String(budget.retryAfterSeconds) },
  });

  try {
    await connectDB();
    const now = new Date();
    // Neither model output nor user text ever becomes part of the database query.
    const rows = await Event.find({ $and: [
      buildEventFilter({ techOnly: true, includeOngoing: true, spanning: true }, null, now),
      availableRegistrationFilter(now),
    ] })
      .select(searchFields).sort({ startDateTime: 1, _id: 1 }).limit(500).maxTimeMS(5000).lean();
    const { mode, intent } = body.ai === true && rows.length
      ? await interpretEventQuestion(messages[messages.length - 1], gate.userId, now, request.signal, body.allowFallback)
      : { mode: 'local', intent: null };
    // The web chat keeps the draft for retry. Older clients still expect a search response.
    if (mode === 'unavailable') return NextResponse.json({ mode }, { headers });
    const { reply, suggestions, events } = searchEventChat(toFeedEvents(rows), messages, now, [...intents, intent]);
    return NextResponse.json({
      reply, suggestions, mode, intent,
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
