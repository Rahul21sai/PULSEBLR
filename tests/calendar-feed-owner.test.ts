import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GET, PUT } from '@/app/api/me/calendar-feed/route';

const { auth, connect, ensureUser } = vi.hoisted(() => ({
  auth: vi.fn(),
  connect: vi.fn(),
  ensureUser: vi.fn(),
}));
vi.mock('@/auth', () => ({ auth }));
vi.mock('@/lib/mongodb', () => ({ default: connect }));
vi.mock('@/lib/user-record', () => ({ ensureUser }));

const endpoint = 'https://pulseblr.example/api/me/calendar-feed';

describe('private calendar link management', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    auth.mockResolvedValue({ user: { id: 'current-owner' } });
  });

  it.each([GET, PUT])('rejects a previous account’s open tab before touching its successor’s link', async handler => {
    const request = new NextRequest(endpoint, { headers: { 'X-PulseBLR-Owner': 'previous-owner' } });
    const response = await handler(request);
    expect(response.status).toBe(412);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(connect).not.toHaveBeenCalled();
  });

  it('guards the account before validating even a malformed request', async () => {
    auth.mockResolvedValue(null);
    const response = await PUT(new NextRequest(endpoint, { method: 'PUT', body: '{' }));
    expect(response.status).toBe(401);
    expect(connect).not.toHaveBeenCalled();
  });

  it.each(['null', '[]', '{}', '{"enabled":1}', '{"rotate":"yes"}'])('refuses invalid changes before opening the database: %s', async body => {
    const response = await PUT(new NextRequest(endpoint, { method: 'PUT', body }));
    expect(response.status).toBe(400);
    expect(connect).not.toHaveBeenCalled();
  });

  it('returns the existing link to the current owner without allowing browser storage', async () => {
    ensureUser.mockResolvedValue({ calendarFeed: { enabled: true, token: 'test-token' } });
    const response = await GET(new NextRequest(endpoint, { headers: { 'X-PulseBLR-Owner': 'current-owner' } }));
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(ensureUser).toHaveBeenCalledWith('current-owner', undefined, undefined);
    expect((await response.json()).feed).toMatchObject({
      enabled: true,
      url: expect.stringMatching(/\/api\/calendar\/test-token\/feed\.ics$/),
      webcalUrl: expect.stringMatching(/^webcal:\/\//),
    });
  });
});
