import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { auth, submit } = vi.hoisted(() => ({ auth: vi.fn(), submit: vi.fn() }));
vi.mock('@/auth', () => ({ auth }));
vi.mock('@/lib/cards/guest', () => ({ submitGuestCard: submit }));
vi.mock('@/lib/cards/exchange', () => {
  class ExchangeError extends Error {
    constructor(readonly status: number, readonly code: string, message: string) { super(message); }
  }
  return { ExchangeError, unavailable: () => new ExchangeError(404, 'UNAVAILABLE', 'Unavailable.') };
});

import { POST as exchange } from '../app/api/exchanges/[token]/guest/route';
import { POST as card } from '../app/api/card/[token]/guest/route';
import { ExchangeError } from '../lib/cards/exchange';
import { resetRateLimits } from '../lib/security/rate-limit';

const origin = 'https://pulseblr.example';
const invite = 'i'.repeat(43);
const token = 'c'.repeat(22);
const event = 'e'.repeat(22);
const requestId = 'bb72f8f1-c0ce-48ae-9ad0-659e6df6908f';
const data = { name: 'Guest', email: 'Guest@Example.test', consent: true, requestId };
const body = JSON.stringify(data);
const published = { displayName: 'Publisher' };
const context = (token: string) => ({ params: Promise.resolve({ token }) });

function post(query = '', payload: BodyInit | null = body, headers: Record<string, string> = {}, base = origin) {
  return new Request(base + '/api/card/' + token + '/guest' + query, {
    method: 'POST', headers: { origin: base, 'content-type': 'application/json; charset=UTF-8', ...headers },
    body: payload,
  });
}

beforeEach(() => {
  vi.stubEnv('NEXTAUTH_URL', origin + '/');
  resetRateLimits();
  auth.mockReset().mockResolvedValue(null);
  submit.mockReset().mockResolvedValue({ accepted: true, card: published, contactId: 'private', userId: 'private' });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  resetRateLimits();
});

describe('anonymous card replies', () => {
  it.each([
    { handler: exchange, target: { kind: 'exchange', token: invite }, query: '' },
    { handler: card, target: { kind: 'card', token }, query: '' },
    { handler: card, target: { kind: 'card', token, eventToken: event }, query: '?event=' + event },
  ])('submits one guest reply to $target and returns only the public card', async ({ handler, target, query }) => {
    const res = await handler(post(query), context(target.token));
    expect(res.status).toBe(200);
    expect(submit).toHaveBeenCalledExactlyOnceWith(target, { name: 'Guest', email: 'guest@example.test', requestId });
    expect(await res.json()).toEqual({ accepted: true, card: published });
    expect(res.headers.get('cache-control')).toContain('no-store');
    expect(res.headers.get('referrer-policy')).toBe('no-referrer');
  });

  it('accepts the configured local development origin', async () => {
    vi.stubEnv('NEXTAUTH_URL', 'http://localhost:3101');
    expect((await card(post('', body, {}, 'http://localhost:3101'), context(token))).status).toBe(200);
  });

  it('rejects a missing or untrusted origin, cross-origin fetch and non-JSON writes before reading the body', async () => {
    const missing = post();
    missing.headers.delete('origin');
    for (const req of [missing, post('', body, {}, 'https://other.example'), post('', body, { 'sec-fetch-site': 'cross-site' })]) {
      expect((await card(req, context(token))).status).toBe(403);
      expect(req.bodyUsed).toBe(false);
    }
    expect((await card(post('', body, { 'content-type': 'text/plain' }), context(token))).status).toBe(415);
    expect(auth).not.toHaveBeenCalled();
    expect(submit).not.toHaveBeenCalled();
  });

  it('rejects signed-in users including the issuer before reading contact details', async () => {
    auth.mockResolvedValue({ user: { id: 'owner' } });
    const req = post();
    expect((await card(req, context(token))).status).toBe(409);
    expect((await exchange(req, context(invite))).status).toBe(409);
    expect(req.bodyUsed).toBe(false);
    expect(submit).not.toHaveBeenCalled();
  });

  it('never falls back to the general folder on invalid presentation or link tokens', async () => {
    for (const query of ['?event=', '?event=bad', '?folderId=other', '?event=' + event + '&event=' + event]) {
      expect((await card(post(query), context(token))).status).toBe(404);
    }
    expect((await card(post(), context('invalid'))).status).toBe(404);
    expect((await exchange(post(), context(token))).status).toBe(404);
    expect((await exchange(post('?event=' + event), context(invite))).status).toBe(404);
    expect(submit).not.toHaveBeenCalled();
  });

  it('rejects malformed bodies, invalid consent and undeclared fields', async () => {
    for (const payload of [null, '{', JSON.stringify({ ...data, consent: false }), JSON.stringify({ ...data, userId: 'id' })]) {
      expect((await exchange(post('', payload), context(invite))).status).toBe(400);
    }
    expect(submit).not.toHaveBeenCalled();
  });

  it('bounds declared length and actual byte count independently', async () => {
    const declared = post('', body, { 'content-length': '8193' });
    expect((await card(declared, context(token))).status).toBe(413);
    expect(declared.bodyUsed).toBe(false);
    for (const headers of [{}, { 'content-length': '12' }] as Record<string, string>[]) {
      const bytes = JSON.stringify({ ...data, name: 'é'.repeat(4200) });
      expect((await card(post('', bytes, headers), context(token))).status).toBe(413);
    }
    expect(submit).not.toHaveBeenCalled();
  });

  it('shares a per-client limit between link types and includes a retry interval', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1000);
    for (let n = 0; n < 10; n++) await card(post('', '{}'), context(token));
    const res = await exchange(post(), context(invite));
    expect(res.status).toBe(429);
    expect(Number(res.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(submit).not.toHaveBeenCalled();
  });

  it('passes through controlled invitation failures and keeps unexpected errors private', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    submit.mockRejectedValueOnce(new ExchangeError(410, 'CLOSED', 'Link expired.')).mockRejectedValueOnce(new Error(data.email));
    const closed = await exchange(post(), context(invite));
    expect(closed.status).toBe(410);
    expect(await closed.json()).toEqual({ error: 'Link expired.', code: 'CLOSED' });
    const failed = await card(post(), context(token));
    expect(failed.status).toBe(503);
    expect(failed.headers.get('cache-control')).toContain('no-store');
    expect(await failed.text()).not.toContain(data.email);
    expect(log).not.toHaveBeenCalled();
  });
});
