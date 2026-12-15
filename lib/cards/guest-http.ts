import { auth } from '@/auth';
import { canonicalOrigin } from '../canonical-origin';
import { clientKey, rateLimit } from '../security/rate-limit';
import { ExchangeError, unavailable } from './exchange';
import { exchangeJson } from './exchange-http';
import { isExchangeToken } from './exchange-token';
import { submitGuestCard } from './guest';
import { parseGuestCardInput } from './guest-input';
import { isCardContextToken } from './input';

const MAX_BYTES = 8192;

async function readGuestBody(request: Request): Promise<unknown> {
  const tooLarge = new ExchangeError(413, 'TOO_LARGE', 'Guest card is too large.');
  const malformed = new ExchangeError(400, 'INVALID_BODY', 'Expected a JSON guest card.');
  if (Number(request.headers.get('content-length')) > MAX_BYTES) throw tooLarge;
  const reader = request.body?.getReader();
  if (!reader) throw malformed;
  // Count actual bytes even if Content-Length is missing or incorrect.
  const bytes = new Uint8Array(MAX_BYTES);
  let used = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (used + value.byteLength > MAX_BYTES) {
        void reader.cancel().catch(() => {});
        throw tooLarge;
      }
      bytes.set(value, used);
      used += value.byteLength;
    }
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, used)));
  } catch (error) {
    throw error === tooLarge ? tooLarge : malformed;
  } finally {
    reader.releaseLock();
  }
}

export function guestCardHandler(kind: 'exchange' | 'card') {
  return async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
    try {
      const site = request.headers.get('sec-fetch-site');
      if (request.headers.get('origin') !== canonicalOrigin() || (site !== null && site !== 'same-origin')) {
        return exchangeJson({ error: 'Open the card in PulseBLR to reply.' }, 403);
      }
      if (request.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
        return exchangeJson({ error: 'Expected application/json.' }, 415);
      }
      const limit = rateLimit(clientKey(request, 'guest-card'), { limit: 10, windowMs: 60_000 });
      if (!limit.ok) {
        const response = exchangeJson({ error: 'Too many replies. Try again shortly.' }, 429);
        response.headers.set('Retry-After', String(limit.retryAfterSeconds));
        return response;
      }
      const { token } = await params;
      const query = new URL(request.url).searchParams;
      const events = query.getAll('event');
      if (kind === 'exchange') {
        if (!isExchangeToken(token) || query.size) throw unavailable();
      } else if (!/^[a-zA-Z0-9_-]{16,128}$/.test(token) || query.size !== events.length || events.length > 1 ||
          (events.length === 1 && !isCardContextToken(events[0]))) {
        throw unavailable();
      }
      if (await auth()) {
        return exchangeJson({ error: 'You are signed in. Reload to exchange your PulseBLR card.' }, 409);
      }
      const input = parseGuestCardInput(await readGuestBody(request));
      if (!input.ok) return exchangeJson({ error: input.error }, 400);
      const target = { kind, token, ...(events.length ? { eventToken: events[0] } : {}) };
      const { accepted, card } = await submitGuestCard(target, input.value);
      return exchangeJson({ accepted, card });
    } catch (error) {
      if (error instanceof ExchangeError) return exchangeJson({ error: error.message, code: error.code }, error.status);
      // A storage exception can contain guest details or a token. Never echo or log it.
      return exchangeJson({ error: 'Could not share your card. Please try again.' }, 503);
    }
  };
}
