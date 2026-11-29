import { NextResponse } from 'next/server';
import { requireUser } from '../api-auth';
import { errorLogLine } from '../http/errors';
import { ExchangeError } from './exchange';

const headers = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' };

export function exchangeJson(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers });
}

export function exchangeFailure(error: unknown) {
  if (error instanceof ExchangeError) return exchangeJson({ error: error.message, code: error.code }, error.status);
  console.error('Card exchange failed:', errorLogLine(error));
  return exchangeJson({ error: 'Could not complete the exchange. Please try again.' }, 503);
}

export async function exchangeOwner(request: Request) {
  const gate = await requireUser();
  if ('response' in gate) return { response: exchangeJson({ error: 'Unauthorized' }, 401) };
  const owner = request.headers.get('X-PulseBLR-Owner');
  if (owner !== null && gate.userId !== owner) {
    return { response: exchangeJson({ error: 'Your account changed. Reload before exchanging cards.' }, 412) };
  }
  return { userId: gate.userId };
}
