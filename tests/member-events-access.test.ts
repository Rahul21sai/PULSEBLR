import { NextRequest } from 'next/server';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as companies } from '@/app/api/companies/route';
import { POST as chat } from '@/app/api/events/chat/route';
import CompaniesLayout from '@/app/companies/layout';
import DigestPage from '@/app/digest/page';
import EventDirectory from '@/app/events/page';
import { buildEventFilter } from '@/lib/events/query';

const { auth, connect, find, week, card, rows } = vi.hoisted(() => ({
  auth: vi.fn(), connect: vi.fn(), find: vi.fn(), week: vi.fn(), card: vi.fn(), rows: vi.fn(),
}));

vi.mock('@/auth', () => ({ auth }));
vi.mock('@/lib/mongodb', () => ({ default: connect }));
vi.mock('@/lib/models/Event', async original => ({
  ...await original<typeof import('@/lib/models/Event')>(), default: { find },
}));
vi.mock('@/lib/notifications/digest', () => ({ getPublicDigestWeek: week }));
vi.mock('next/navigation', () => ({ redirect: (target: string) => { throw Error(target); } }));
vi.mock('@/app/components/AppShell', () => ({ default: ({ children }: { children: ReactNode }) => children }));
vi.mock('@/app/components/PublicNav', () => ({ MemberLink: () => null }));
vi.mock('@/app/components/GuestEventPreview', () => ({ GuestEventPicks: () => 'Preview only' }));
vi.mock('@/app/components/GuestDirectoryView', () => ({ default: () => null }));
vi.mock('@/app/components/EventGridCard', () => ({ default: card }));
vi.mock('@/app/topics/ViewerEventRows', () => ({ default: rows }));

const now = new Date('2027-02-05T06:00:00Z');
const member = { user: { id: 'member' } };
const event = {
  _id: 'one', title: 'AI workshop', startDateTime: new Date('2027-02-06T06:00:00Z'),
  organizer: 'Tech Guild', isFree: true, venue: 'City Hall', applyLink: 'private-registration',
  sourceUrl: 'private-source', onlineLink: 'private-room', description: 'registration in description',
};
function ask(messages: unknown) {
  return chat(new Request('https://example.test/api/events/chat', { method: 'POST', body: JSON.stringify({ messages }) }));
}
beforeEach(() => {
  vi.resetAllMocks();
  auth.mockResolvedValue(null);
  vi.useFakeTimers();
  vi.setSystemTime(now);
});
afterEach(() => vi.useRealTimers());

describe('guest previews and member discovery', () => {
  it('returns the fixed preview and sends deeper pages and searches to their sign-in destination before any query', async () => {
    const page = await EventDirectory({ searchParams: Promise.resolve({}) });
    expect(renderToStaticMarkup(page)).toContain('Preview only');
    for (const params of [{ page: '2' }, { q: 'cloud' }]) {
      const target = '/events?' + new URLSearchParams(Object.entries(params));
      await expect(EventDirectory({ searchParams: Promise.resolve(params) }))
        .rejects.toThrow('/login?callbackUrl=' + encodeURIComponent(target));
    }
    expect(connect).not.toHaveBeenCalled();
  });

  it('protects the companies page, directory API and chat before any data read', async () => {
    await expect(CompaniesLayout({ children: 'directory' })).rejects.toThrow('/login?callbackUrl=%2Fcompanies');
    expect((await companies(new NextRequest('https://example.test/api/companies'))).status).toBe(401);
    expect((await ask([])).status).toBe(401);
    expect(connect).not.toHaveBeenCalled();
    auth.mockResolvedValue(member);
    expect(await CompaniesLayout({ children: 'directory' })).toBe('directory');
  });

  it('caps the digest even when the loader returns extra rows, and strips links from guest client props', async () => {
    const events = Array.from({ length: 12 }, (_, i) => ({ ...event, _id: String(i) }));
    week.mockResolvedValue({ events, total: 17, free: 12, inPerson: 10, from: now, to: new Date('2027-02-12') });
    const html = renderToStaticMarkup(await DigestPage());
    expect(week).toHaveBeenCalledWith({ limit: 6 });
    expect(html).toContain('/login?callbackUrl=%2Fdigest');
    expect(card).toHaveBeenCalledTimes(6);
    expect(rows).not.toHaveBeenCalled();
    for (const [props] of card.mock.calls) {
      expect(props.preview).toBe(true);
      expect(props.event).toMatchObject({ title: event.title });
      for (const key of ['applyLink', 'sourceUrl', 'onlineLink', 'description']) expect(props.event).not.toHaveProperty(key);
    }
    auth.mockResolvedValue(member);
    renderToStaticMarkup(await DigestPage());
    expect(week).toHaveBeenLastCalledWith({ limit: 12 });
    expect(rows.mock.calls[0][0].events).toHaveLength(12);
  });

  it('rejects malformed or excessive chat history before a database query', async () => {
    auth.mockResolvedValue(member);
    for (const messages of [null, [], [' '], [false], ['x'.repeat(241)], Array(11).fill('AI')]) {
      expect((await ask(messages)).status).toBe(400);
    }
    expect(connect).not.toHaveBeenCalled();
  });

  it('searches shared events and returns just the matching card facts', async () => {
    auth.mockResolvedValue(member);
    const query = {
      select: vi.fn().mockReturnThis(), sort: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(),
      maxTimeMS: vi.fn().mockReturnThis(), lean: vi.fn().mockResolvedValue([event, { ...event, _id: 'two', isFree: false }]),
    };
    find.mockReturnValue(query);
    const result = await ask(['AI workshops', 'Only free']);
    expect(result.status).toBe(200);
    expect(result.headers.get('Cache-Control')).toBe('private, no-store');
    expect(find).toHaveBeenCalledWith(buildEventFilter({ techOnly: true, includeOngoing: true }, null, now));
    expect(query.select.mock.calls[0][0]).not.toMatch(/applyLink|sourceUrl|onlineLink/);
    expect((await result.json()).events).toEqual([{
      _id: event._id, title: event.title, venue: event.venue, startDateTime: event.startDateTime.toISOString(), dateOnlyStart: false,
    }]);
  });
});
