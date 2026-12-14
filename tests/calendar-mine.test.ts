import { NextRequest, NextResponse } from 'next/server';
import { beforeEach, expect, it, vi } from 'vitest';
import { GET as month } from '@/app/api/events/calendar/route';
import { GET as day } from '@/app/api/events/route';

const mocks = vi.hoisted(() => ({
  user: vi.fn(), distinct: vi.fn(), aggregate: vi.fn(), find: vi.fn(), lean: vi.fn(), countDocuments: vi.fn(),
}));
vi.mock('@/lib/api-auth', () => ({ requireUser: mocks.user }));
vi.mock('@/lib/mongodb', () => ({ default: async () => undefined }));
vi.mock('@/lib/llm/tagger', () => ({ keywordTagging: vi.fn() }));
vi.mock('@/lib/models/TrackerEntry', () => ({ default: { distinct: mocks.distinct } }));
vi.mock('@/lib/models/Event', () => ({ default: mocks }));

const url = 'https://pulseblr.test/api/events';
const options = 'techOnly=true&mine=true&userId=another-viewer';
const monthRequest = () => new NextRequest(`${url}/calendar?month=2026-12&${options}`);
const dayRequest = () => new NextRequest(`${url}?${options}`);

beforeEach(() => {
  vi.resetAllMocks();
  mocks.user.mockResolvedValue({ userId: 'viewer' });
  mocks.aggregate.mockResolvedValue([]);
  mocks.countDocuments.mockResolvedValue(0);
  mocks.lean.mockResolvedValue([]);
  mocks.find.mockReturnValue({
    select() { return this; }, sort() { return this; }, skip() { return this; },
    limit() { return this; }, lean: mocks.lean,
  });
});

it('scopes month, day and both totals to the same session and preserves all visibility rules even for an empty tracker', async () => {
  mocks.distinct.mockResolvedValue([]);
  for (const response of [await month(monthRequest()), await day(dayRequest())]) {
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  }
  expect(mocks.distinct).toHaveBeenCalledTimes(2);
  for (const args of mocks.distinct.mock.calls) {
    expect(args).toEqual(['eventId', { userId: 'viewer', status: {
      $in: ['New', 'Interested', 'Applied', 'Shortlisted', 'Confirmed', 'Attended'],
    } }]);
  }
  const filter = expect.objectContaining({ _id: { $in: [] }, isTechEvent: true, $and: expect.any(Array) });
  expect(mocks.aggregate.mock.calls[0][0][0].$match).toEqual(filter);
  expect(mocks.find).toHaveBeenCalledWith(filter);
  expect(mocks.countDocuments.mock.calls).toEqual([[filter], [filter]]);
});

it('requires authentication before looking up any plans', async () => {
  mocks.user.mockImplementation(async () => ({ response: NextResponse.json({}, { status: 401 }) }));
  expect((await month(monthRequest())).status).toBe(401);
  expect((await day(dayRequest())).status).toBe(401);
  expect(mocks.distinct).not.toHaveBeenCalled();
});

it('keeps registered events in My events after removing their bookmark', async () => {
  mocks.distinct.mockResolvedValueOnce(['event']).mockResolvedValueOnce([]);
  mocks.lean.mockResolvedValue([{ _id: 'event' }]);
  const response = await day(dayRequest());
  const row = (await response.json()).events[0];
  expect(row._id).toBe('event');
  expect(row.tracked).toBeFalsy();
  expect(mocks.distinct).toHaveBeenLastCalledWith('eventId', {
    userId: 'viewer', eventId: { $in: ['event'] }, bookmarked: { $ne: false },
  });
});
