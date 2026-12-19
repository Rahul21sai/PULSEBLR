import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { auth, connect, aggregate, count, find, findById, distinct, trackerFind, metric } = vi.hoisted(() => ({
  auth: vi.fn(), connect: vi.fn(), aggregate: vi.fn(), count: vi.fn(),
  find: vi.fn(), findById: vi.fn(), distinct: vi.fn(), trackerFind: vi.fn(), metric: vi.fn(),
}));
vi.mock('@/auth', () => ({ auth }));
vi.mock('@/lib/mongodb', () => ({ default: connect }));
vi.mock('@/lib/models/Event', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/models/Event')>(),
  default: { aggregate, find, findById, countDocuments: count },
}));
vi.mock('@/lib/models/TrackerEntry', () => ({ default: { distinct, find: trackerFind } }));
vi.mock('@/lib/guest-preview/metrics', () => ({ countGuestPreviewLoad: metric }));

import { GET as directory } from '../app/api/events/route';
import { GET as facets } from '../app/api/events/facets/route';
import { GET as calendar } from '../app/api/events/calendar/route';
import { GET as preview } from '../app/api/events/preview/route';
import { GET as detail } from '../app/api/events/[id]/route';
import { buildEventFilter } from '../lib/events/query';
import { discoveryRankExpr, discoverySort } from '../lib/events/discovery-order';

const now = new Date('2027-02-06T10:00:00Z');
const event = { _id: 'a', title: 'QA meet', organizer: 'QA community', price: 250, startDateTime: now };
const request = (path: string) => new NextRequest('https://pulseblr.example/api/events' + path);
beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(now);
});
afterEach(() => vi.useRealTimers());

describe('guest discovery', () => {
  it('requires a real session before reading the directory, facets or calendar', async () => {
    auth.mockResolvedValue(null);
    for (const route of [directory, facets, calendar]) {
      expect((await route(request('?publicOnly=true&month=2999-14'))).status).toBe(401);
    }
    expect(connect).not.toHaveBeenCalled();
  });

  it('serves the detail and scopes its recommendations for a member', async () => {
    const id = '000000000000000000000001';
    auth.mockResolvedValue({ user: { id: 'member' } });
    const row = { ...event, _id: id, applyLink: 'https://example.org/register', visibility: 'public' };
    findById.mockReturnValue({ select: vi.fn().mockReturnThis(), lean: vi.fn().mockResolvedValue(row) });
    find.mockReturnValue({ select: vi.fn().mockReturnThis(), sort: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(), lean: vi.fn().mockResolvedValue([{ ...event, title: 'A member suggestion' }]) });
    trackerFind.mockReturnValue({
      select: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue([{ eventId: id, bookmarked: false }]),
    });
    const response = await detail(request('/' + id), { params: Promise.resolve({ id }) });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.event).toMatchObject({ _id: id, applyLink: row.applyLink });
    expect(body.event.tracked).toBeFalsy();
    expect(trackerFind).toHaveBeenCalledWith({ userId: 'member', eventId: { $in: [expect.anything()] } });
    expect(body.event.inTracker).toBe(true);
    expect(body.related.map((r: { title: string }) => r.title)).toEqual(['A member suggestion']);
    expect(find).toHaveBeenCalledOnce();
  });

  it('returns member-scoped filter and calendar counts after sign-in', async () => {
    auth.mockResolvedValue({ user: { id: 'member' } });
    aggregate.mockResolvedValue([]);
    count.mockResolvedValue(0);
    for (const route of [facets, calendar]) {
      const response = await route(request('?techOnly=true&month=2027-02'));
      expect(response.status).toBe(200);
      expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    }
    for (const [query] of aggregate.mock.calls) {
      expect(query[0].$match.$and[0].$or).toContainEqual({ createdByUserId: 'member' });
    }
    expect(connect).toHaveBeenCalledTimes(2);
  });

  it('keeps each preview selection public, stable, projected and bounded', async () => {
    const second = { ...event, _id: 'b', title: 'Robotics Bengaluru' };
    aggregate.mockResolvedValueOnce([
      { event: { ...event, applyLink: 'direct', onlineLink: 'join', sourceUrl: 'source', description: 'private' }, clusterKey: 'one-occurrence' },
      { event: { ...event, _id: 'copy', title: 'Cross-post' }, clusterKey: 'one-occurrence' },
      { event: { ...event, _id: 'same-time' } },
      { event: second },
      ...['c', 'd', 'e', 'f', 'g'].map(id => ({ event: { ...event, _id: id, title: 'Event ' + id } })),
    ]);
    count.mockResolvedValue(100);
    const previewRequest: (req: NextRequest) => ReturnType<typeof preview> = preview;
    const response = await previewRequest(request('/preview?page=3&limit=99&includePast=true&techOnly=false&q=other'));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.total).toBe(100);
    expect(body.events.map((row: { _id: string }) => row._id)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(body.events[0]).toMatchObject({ organizer: event.organizer, price: 250, startDateTime: now.toISOString() });
    expect(body.events[0]).not.toHaveProperty('clusterKey');
    const filter = buildEventFilter({ techOnly: true, includeOngoing: true }, null);
    expect(count).toHaveBeenCalledWith(filter);
    expect(aggregate).toHaveBeenCalledOnce();
    const query = aggregate.mock.calls[0][0];
    expect(query[0].$match.$and[0]).toEqual(filter);
    expect(query[0].$match.$and[1]).toMatchObject({ soldOut: { $ne: true }, $or: [
      { registrationDeadline: null }, { registrationDeadline: { $gte: expect.any(Date) } },
    ] });
    expect(query.slice(1, 4)).toEqual([
      { $set: { pinned: { $eq: [{ $type: '$spotlightAt' }, 'date'] }, discoveryRank: discoveryRankExpr() } },
      { $sort: { pinned: -1, ...discoverySort } },
      { $limit: 18 },
    ]);
    const projection = query[4].$project.event;
    expect(projection).toMatchObject({ organizer: '$organizer', price: '$price', imageUrl: '$imageUrl' });
    expect(projection).not.toHaveProperty('createdByUserId');
    expect(projection).not.toHaveProperty('clusterKey');
    for (const key of ['applyLink', 'onlineLink', 'sourceUrl', 'description']) {
      expect(projection).not.toHaveProperty(key);
      expect(body.events[0]).not.toHaveProperty(key);
    }
    expect(auth).not.toHaveBeenCalled();
    expect(metric).toHaveBeenCalledOnce();
  });

  it('prioritises different hosts without losing separate dates in a short feed', async () => {
    const next = new Date(+now + 3 * 86400000);
    aggregate.mockResolvedValueOnce([
      { event },
      { event: { ...event, _id: 'later', organizer: ' QA COMMUNITY ', startDateTime: next } },
      { event: { ...event, _id: 'other', title: 'Cloud meetup', organizer: 'Cloud BLR' } },
    ]);
    count.mockResolvedValue(3);
    const body = await (await preview()).json();
    expect(body.events.map((row: { _id: string }) => row._id)).toEqual(['a', 'other', 'later']);
  });

  it.each([0, 1])('uses the real available count when only %i event(s) qualify', async total => {
    count.mockResolvedValue(total);
    aggregate.mockResolvedValueOnce(total ? [{ event }] : []);
    expect(await (await preview()).json()).toMatchObject({
      total, events: total ? [expect.objectContaining({ _id: 'a' })] : [],
    });
    expect(aggregate).toHaveBeenCalledOnce();
  });

  it('ranks the whole member result before paging without projecting internal proof', async () => {
    auth.mockResolvedValue({ user: { id: 'member' } });
    aggregate.mockResolvedValue([event]);
    distinct.mockResolvedValue([]);
    count.mockResolvedValue(21);
    const response = await directory(request('?techOnly=true&sort=connections&page=2&limit=10'));
    expect(response.status).toBe(200);
    const pipeline = aggregate.mock.calls[0][0];
    expect(pipeline.slice(1, 5)).toEqual([
      { $set: { discoveryRank: discoveryRankExpr() } },
      { $sort: discoverySort },
      { $skip: 10 },
      { $limit: 10 },
    ]);
    expect(pipeline[5].$project).not.toHaveProperty('reviewedEditionId');
    expect(pipeline[5].$project).not.toHaveProperty('discoveryRank');
    expect(count).toHaveBeenCalledWith(pipeline[0].$match);
    expect(find).not.toHaveBeenCalled();
  });

  it.each([false, true])('uses the member session for saved states with publicOnly=%s', async publicOnly => {
    auth.mockResolvedValue({ user: { id: 'member' } });
    const query = { select: vi.fn().mockReturnThis(), sort: vi.fn().mockReturnThis(),
      skip: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(), lean: vi.fn().mockResolvedValue([event]) };
    find.mockReturnValue(query);
    distinct.mockResolvedValue(['a']);
    count.mockResolvedValue(1);
    const response = await directory(request('?techOnly=true&publicOnly=' + publicOnly));
    expect(find).toHaveBeenCalledWith(buildEventFilter({ techOnly: true, includeOngoing: true }, publicOnly ? null : 'member'));
    expect(distinct).toHaveBeenCalledWith('eventId', { userId: 'member', eventId: { $in: ['a'] }, bookmarked: { $ne: false } });
    expect((await response.json()).events[0].tracked).toBe(true);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  });
});
