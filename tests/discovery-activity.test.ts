import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { currentUser, connect, updateOne, days, users } = vi.hoisted(() => ({
  currentUser: vi.fn(), connect: vi.fn(), updateOne: vi.fn(), days: vi.fn(), users: vi.fn(),
}));
vi.mock('@/lib/auth-helpers', () => ({ getCurrentUserId: currentUser }));
vi.mock('@/lib/mongodb', () => ({ default: connect }));
vi.mock('@/lib/canonical-origin', () => ({ canonicalOrigin: () => 'https://pulseblr.example' }));
vi.mock('@/lib/models/User', () => ({ default: { aggregate: users } }));
vi.mock('@/lib/models/TrackerEntry', () => ({ default: { collection: { name: 'trackerentries' } } }));
vi.mock('mongoose', () => ({
  default: { connection: { collection: () => ({ updateOne, aggregate: days }) } },
}));

import { POST } from '../app/api/discovery-activity/route';
import { DISCOVERY_HEADER, reportGuestActivity } from '../lib/guest-preview/discovery';
import { countGuestPreviewLoad, previewEngagement } from '../lib/guest-preview/metrics';
import { resetRateLimits } from '../lib/security/rate-limit';

const origin = 'https://pulseblr.example';
function report(activity: string, headers: Record<string, string> = { origin }) {
  return POST(new Request(origin + '/api/discovery-activity', {
    method: 'POST', headers: { ...headers, [DISCOVERY_HEADER]: activity },
  }));
}

beforeEach(() => {
  resetRateLimits();
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2027-02-06T19:00:00Z')); // Feb 7 in Bengaluru
  currentUser.mockResolvedValue(null);
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('first-party discovery counters', () => {
  it('rejects unrelated origins before processing any signal', async () => {
    const cases: Record<string, string>[] = [{}, { origin: 'https://other.example' }, { origin, 'sec-fetch-site': 'cross-site' }];
    for (const headers of cases) {
      expect((await report('invalid', headers)).status).toBe(403);
    }
    expect((await report('loads')).status).toBe(400);
    expect(currentUser).not.toHaveBeenCalled();
    expect(connect).not.toHaveBeenCalled();
  });

  it('drops member actions and limits repeated requests without recording an identity', async () => {
    currentUser.mockResolvedValue('member');
    for (let n = 0; n < 60; n++) expect((await report('registrationClicks')).status).toBe(204);
    expect((await report('registrationClicks')).status).toBe(429);
    expect(connect).not.toHaveBeenCalled();
    expect(updateOne).not.toHaveBeenCalled();
  });

  it('batches simultaneous actions into only dated totals', async () => {
    const pending = Promise.all([
      report('registrationClicks'), report('directoryViews'), report('directoryViews'), countGuestPreviewLoad(),
    ]);
    await vi.advanceTimersByTimeAsync(50);
    const [registration, first, second] = await pending;
    expect([registration.status, first.status, second.status]).toEqual([204, 204, 204]);
    expect(updateOne).toHaveBeenCalledOnce();
    expect(updateOne).toHaveBeenCalledWith(
      { _id: '2027-02-07' },
      { $inc: { loads: 1, directoryViews: 2, registrationClicks: 1 } },
      { upsert: true, timeoutMS: 1000 },
    );
  });

  it('sends only a fixed activity label and strips the page path from the referrer', () => {
    const request = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', request);
    reportGuestActivity('registrationClicks');
    expect(request).toHaveBeenCalledWith('/api/discovery-activity', {
      method: 'POST', headers: { [DISCOVERY_HEADER]: 'registrationClicks' },
      mode: 'same-origin', referrerPolicy: 'origin', keepalive: true,
    });
  });

  it('keeps preview attribution separate from all new accounts and existing published cards', async () => {
    days.mockReturnValue({ toArray: async () => [{ loads: 18 }] });
    users.mockResolvedValueOnce([{ signups: 3, saved: 2, eligible: 1, returned: 1 }])
      .mockResolvedValueOnce([{ newAccounts: 8, newWithCard: 4, published: 12 }]);
    expect(await previewEngagement(7)).toEqual({
      loads: 18, directoryViews: 0, registrationClicks: 0, signups: 3, saved: 2,
      eligible: 1, returned: 1, newAccounts: 8, newWithCard: 4, published: 12,
    });
    expect(days.mock.calls[0][0][0].$match._id).toEqual({ $gte: '2027-02-01', $lte: '2027-02-07' });
    expect(users.mock.calls[0][0][1].$lookup.pipeline[0].$match.bookmarked).toEqual({ $ne: false });
    const cards = users.mock.calls[1][0][1].$group;
    expect(cards.published.$sum.$cond[0].$and).toContainEqual({ $eq: ['$card.enabled', true] });
    expect(cards.newWithCard.$sum.$cond[0].$and).toEqual([cards.newAccounts.$sum.$cond[0], cards.published.$sum.$cond[0]]);
  });
});
