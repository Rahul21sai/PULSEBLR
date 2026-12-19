import { NextRequest } from 'next/server';
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { auth, connect, findById, find, topics } = vi.hoisted(() => ({
  auth: vi.fn(), connect: vi.fn(), findById: vi.fn(), find: vi.fn(), topics: vi.fn(),
}));
vi.mock('@/auth', () => ({ auth }));
vi.mock('@/lib/mongodb', () => ({ default: connect }));
vi.mock('@/lib/models/Event', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/models/Event')>(),
  default: { findById, find },
}));
vi.mock('@/lib/events/topic-counts', () => ({ publishedTopics: topics }));
vi.mock('next/og', () => ({
  // Inspect the content supplied to the image renderer without encoding a PNG.
  ImageResponse: class extends Response {
    constructor(element: ReactElement, init: ResponseInit) {
      super(renderToStaticMarkup(element), init);
    }
  },
}));

import EventDetailPage, { generateMetadata } from '@/app/events/[id]/page';
import eventImage from '@/app/events/[id]/opengraph-image';
import { GET as detail } from '@/app/api/events/[id]/route';
import { GET as calendar } from '@/app/api/events/[id]/ics/route';
import sitemap from '@/app/sitemap';

const id = '000000000000000000000001';
const params = Promise.resolve({ id });
const event = {
  _id: id, title: 'Member meetup', source: 'meetup', sourceUrl: 'https://example.org/register',
  startDateTime: new Date('2028-03-12T09:00:00Z'), format: 'offline', venue: 'Meetup hall',
  visibility: 'public', isFree: true, category: [],
};
const request = new NextRequest('https://pulseblr.example/api/events/' + id);
const row = (values: object) => findById.mockReturnValue({
  select: vi.fn().mockReturnThis(), lean: vi.fn().mockResolvedValue(values),
});

beforeEach(() => {
  vi.resetAllMocks();
  auth.mockResolvedValue(null);
  row(event);
});

describe('member event access', () => {
  it('redirects both page and metadata to sign-in before reading the event', async () => {
    for (const render of [EventDetailPage, generateMetadata]) {
      await expect(render({ params })).rejects.toMatchObject({
        digest: expect.stringContaining('/login?callbackUrl=%2Fevents%2F' + id),
      });
    }
    expect(connect).not.toHaveBeenCalled();
    expect(findById).not.toHaveBeenCalled();
  });

  it('requires a user ID for the event JSON and calendar, even before validating the event ID', async () => {
    for (const session of [null, { user: {} }]) {
      auth.mockResolvedValue(session);
      for (const get of [detail, calendar]) {
        for (const eventId of [id, 'invalid']) {
          const response = await get(request, { params: Promise.resolve({ id: eventId }) });
          expect(response.status).toBe(401);
          expect(await response.json()).toEqual({ error: 'Unauthorized' });
        }
      }
    }
    expect(connect).not.toHaveBeenCalled();
    expect(findById).not.toHaveBeenCalled();
  });

  it('redirects saved aliases to the preferred listing after checking access', async () => {
    auth.mockResolvedValue({ user: { id: 'reader' } });
    const preferred = '000000000000000000000002';
    row({ ...event, supersededBy: preferred });
    await expect(EventDetailPage({ params })).rejects.toMatchObject({
      digest: expect.stringContaining('/events/' + preferred),
    });
    for (const [get, suffix] of [[detail, ''], [calendar, '/ics']] as const) {
      const response = await get(request, { params });
      expect(response.status).toBe(307);
      expect(response.headers.get('location')).toBe('https://pulseblr.example/api/events/' + preferred + suffix);
      expect(response.headers.get('cache-control')).toBe('private, no-store');
    }
    row({ ...event, deletedAt: new Date(), supersededBy: preferred });
    for (const get of [detail, calendar]) expect((await get(request, { params })).status).toBe(404);
  });

  it('gives link-preview crawlers generic artwork without looking up the event', async () => {
    const image = await eventImage({ params });
    expect(image.headers.get('cache-control')).toBe('private, no-store');
    expect(await image.text()).not.toContain(event.title);
    expect(connect).not.toHaveBeenCalled();
    expect(findById).not.toHaveBeenCalled();
  });

  it('keeps member calendar downloads and event artwork out of shared caches', async () => {
    auth.mockResolvedValue({ user: { id: 'reader' } });
    const file = await calendar(request, { params });
    expect(file.status).toBe(200);
    expect(file.headers.get('cache-control')).toBe('private, no-store');
    expect(await file.text()).toContain('SUMMARY:' + event.title);
    const image = await eventImage({ params });
    expect(image.headers.get('cache-control')).toBe('private, no-store');
    expect(await image.text()).toContain(event.title);
  });

  it('keeps private events inaccessible to other members on every route', async () => {
    auth.mockResolvedValue({ user: { id: 'reader' } });
    row({ ...event, visibility: 'private', createdByUserId: 'owner' });
    for (const get of [detail, calendar]) expect((await get(request, { params })).status).toBe(404);
    await expect(EventDetailPage({ params })).rejects.toMatchObject({
      digest: expect.stringContaining('404'),
    });
    const metadata = await generateMetadata({ params });
    expect(metadata.robots).toEqual({ index: false, follow: false });
    expect(JSON.stringify(metadata)).not.toContain(event.title);
    expect(await (await eventImage({ params })).text()).not.toContain(event.title);
    expect(find).not.toHaveBeenCalled();
  });

  it('publishes landing pages and topic summaries without submitting protected event or company URLs', async () => {
    topics.mockResolvedValue([{ topic: { slug: 'cloud' } }]);
    const paths = (await sitemap()).map(entry => new URL(entry.url).pathname);
    expect(paths).toEqual(expect.arrayContaining(['/events', '/digest', '/topics/cloud']));
    expect(paths.some(path => path.startsWith('/events/') || path.startsWith('/companies'))).toBe(false);
    expect(find).not.toHaveBeenCalled();
  });
});
