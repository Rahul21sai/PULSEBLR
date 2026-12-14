import { afterEach, describe, expect, it, vi } from 'vitest';
import { beginSave, claimSave, discardSave, interruptedSaveLogin, saveReturnHref, saveToTracker } from '@/lib/tracker/save-intent';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/tracker/route';

const { database } = vi.hoisted(() => ({ database: vi.fn() }));
vi.mock('@/lib/auth-helpers', () => ({ getCurrentUserId: () => 'current-account' }));
vi.mock('@/lib/mongodb', () => ({ default: database }));

const eventId = '000000000000000000000123';
const target = '/?when=weekend&q=Design%20%26%20UX#results';
function tab() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    removeItem: (key: string) => { data.delete(key); },
    setItem: (key: string, value: string) => { data.set(key, value); },
  };
}

function begin(storage: ReturnType<typeof tab>, owner: string | null = null, url = target) {
  const login = new URL(beginSave(eventId, url, owner, storage), 'https://pulseblr.test');
  expect(login.pathname).toBe('/login');
  expect(login.searchParams.get('callbackUrl')).toBe(url === '/' ? null : url);
  const nonce = login.searchParams.get('saveIntent')!;
  expect(nonce).toBeTruthy();
  return nonce;
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('resuming a tracker save after sign-in', () => {
  it.each([target, '/events/' + eventId, '/'])('recovers the original location %s and saves for the returning account', url => {
    const storage = tab();
    const nonce = begin(storage, null, url);
    const returned = new URL(saveReturnHref(nonce, url), 'https://pulseblr.test');
    expect(returned.pathname).toBe('/complete-save');
    const intent = claimSave(returned.searchParams.get('intent')!, returned.searchParams.get('returnTo')!, 'alice', storage);
    expect(intent).toMatchObject({ owner: 'alice', eventId, returnTo: url });
    discardSave(nonce, storage);
    expect(claimSave(nonce, url, 'alice', storage)).toBeNull();
  });

  it('requires the tab, original destination, and current nonce, and forgets superseded attempts', () => {
    const storage = tab();
    const first = begin(storage);
    const second = begin(storage);
    expect(claimSave(second, target, 'alice', tab())).toBeNull();
    expect(claimSave(second, '/tracker', 'alice', storage)).toBeNull();
    expect(claimSave(first, target, 'alice', storage)).toBeNull();
    discardSave(first, storage);
    expect(claimSave(second, target, 'alice', storage)).toBeTruthy();
  });

  it('leaves neither a cancelled nor an expired save available for a later login', () => {
    vi.useFakeTimers();
    const storage = tab();
    const cancelled = begin(storage);
    expect(interruptedSaveLogin(storage)).toContain('saveIntent=' + cancelled);
    discardSave(cancelled, storage);
    expect(interruptedSaveLogin(storage)).toBeNull();
    expect(claimSave(cancelled, target, 'alice', storage)).toBeNull();
    const expired = begin(storage);
    vi.advanceTimersByTime(10 * 60_000);
    expect(interruptedSaveLogin(storage)).toBeNull();
    expect(claimSave(expired, target, 'alice', storage)).toBeNull();
  });

  it('permits retries only for the account that started or first claimed the save', () => {
    const storage = tab();
    const startedByAlice = begin(storage, 'alice');
    expect(claimSave(startedByAlice, target, 'bob', storage)).toBeNull();
    const startedAsGuest = begin(storage);
    expect(claimSave(startedAsGuest, target, 'alice', storage)?.eventId).toBe(eventId);
    expect(claimSave(startedAsGuest, target, 'alice', storage)?.eventId).toBe(eventId);
    expect(claimSave(startedAsGuest, target, 'bob', storage)).toBeNull();
    expect(claimSave(startedAsGuest, target, 'alice', storage)).toBeNull();
  });

  it.each([[201, 'saved'], [409, 'saved'], [500, 'error'], [401, 'unauthorized'], [404, 'unavailable'], [412, 'changed-account']])(
    'handles HTTP %s without updating existing event status or notes', async (code, result) => {
      const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: Number(code) }));
      vi.stubGlobal('fetch', fetchMock);
      expect(await saveToTracker(eventId, 'alice')).toBe(result);
      expect(fetchMock).toHaveBeenCalledExactlyOnceWith('/api/tracker', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-PulseBLR-Tracker-Owner': 'alice', 'X-PulseBLR-Bookmark': 'true' },
        body: JSON.stringify({ eventId, status: 'Interested' }),
      });
    },
  );

  it('refuses a session switch between claiming a save and receiving its POST', async () => {
    const request = new NextRequest('https://pulseblr.test/api/tracker', {
      method: 'POST', headers: { 'X-PulseBLR-Tracker-Owner': 'previous-account' },
      body: JSON.stringify({ eventId }),
    });
    expect((await POST(request)).status).toBe(412);
    expect(database).not.toHaveBeenCalled();
  });
});
