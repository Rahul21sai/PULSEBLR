import { createExchange } from '@/lib/cards/exchange';
import { exchangeFailure, exchangeJson, exchangeOwner } from '@/lib/cards/exchange-http';
import { isObjectIdLike } from '@/lib/person-types';
import { rateLimit } from '@/lib/security/rate-limit';

export async function POST(request: Request) {
  const gate = await exchangeOwner(request);
  if (gate.response) return gate.response;
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => key !== 'eventId') ||
      ('eventId' in body && !isObjectIdLike(body.eventId))) {
    return exchangeJson({ error: 'Provide a valid event or omit it.' }, 400);
  }
  if (!rateLimit('exchange-create:' + gate.userId, { limit: 30, windowMs: 60_000 }).ok) {
    return exchangeJson({ error: 'Please wait before creating another exchange.' }, 429);
  }
  try {
    return exchangeJson(await createExchange(gate.userId, 'eventId' in body ? body.eventId as string : undefined), 201);
  } catch (error) {
    return exchangeFailure(error);
  }
}
