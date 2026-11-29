import { beforeEach, describe, expect, it, vi } from 'vitest';

const { auth, create, accept, preview, revoke } = vi.hoisted(() => ({
  auth: vi.fn(), create: vi.fn(), accept: vi.fn(), preview: vi.fn(), revoke: vi.fn(),
}));
vi.mock('@/auth', () => ({ auth }));
vi.mock('@/lib/cards/exchange', () => ({
  createExchange: create, acceptExchange: accept, previewExchange: preview, revokeExchange: revoke, ExchangeError: class extends Error {},
}));
import { POST as issue } from '../app/api/exchanges/route';
import { GET, POST, DELETE } from '../app/api/exchanges/[token]/route';

const root = 'https://pulseblr.example/api/exchanges';
const token = 'i'.repeat(43);
const params = { params: Promise.resolve({ token }) };
const mutations = [
  (req: Request) => issue(req),
  (req: Request) => POST(req, params),
  (req: Request) => DELETE(req, params),
];
function request(body: unknown, owner?: string) {
  return new Request(root, { method: 'POST', body: JSON.stringify(body), headers: owner ? { 'X-PulseBLR-Owner': owner } : {} });
}

beforeEach(() => { vi.resetAllMocks(); });

describe('card exchange boundaries', () => {
  it('guards every mutation before judging a body or touching stored cards', async () => {
    auth.mockResolvedValue(null);
    for (const mutate of mutations) expect((await mutate(request(null))).status).toBe(401);
    expect([create, accept, revoke].every(fn => fn.mock.calls.length === 0)).toBe(true);
  });
  it('rejects a stale tab after an account switch on all mutations', async () => {
    auth.mockResolvedValue({ user: { id: 'new-owner' } });
    for (const mutate of mutations) expect((await mutate(request({ accept: true }, 'previous-owner'))).status).toBe(412);
    const staleRead = await GET(request(null, 'previous-owner'), params);
    expect(staleRead.status).toBe(412);
    expect([create, accept, revoke, preview].every(fn => fn.mock.calls.length === 0)).toBe(true);
  });
  it('requires explicit consent and never accepts supplied contact fields or an owner ID', async () => {
    auth.mockResolvedValue({ user: { id: 'current-owner' } });
    for (const body of [null, [], {}, { accept: false }, { accept: true, name: 'Invented' }]) {
      expect((await POST(request(body), params)).status).toBe(400);
    }
    expect((await issue(request({ issuerId: 'someone-else' }))).status).toBe(400);
    expect((await issue(request({ eventId: 'invalid' }))).status).toBe(400);
    expect(accept).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });
  it('serves a public preview without caching it or modifying either contact list', async () => {
    auth.mockResolvedValue(null);
    preview.mockResolvedValue({ state: 'open' });
    const response = await GET(new Request(root), params);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(preview).toHaveBeenCalledWith(token, null);
    expect(accept).not.toHaveBeenCalled();
  });
  it('uses the authenticated viewer for acceptance', async () => {
    auth.mockResolvedValue({ user: { id: 'recipient' } });
    accept.mockResolvedValue({ accepted: true, personId: 'person' });
    const response = await POST(request({ accept: true }, 'recipient'), params);
    expect(await response.json()).toEqual({ accepted: true, personId: 'person' });
    expect(accept).toHaveBeenCalledWith(token, 'recipient');
  });
});
