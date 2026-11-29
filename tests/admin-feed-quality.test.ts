import { NextRequest } from 'next/server';
import sift from 'sift';
import { expect, it, vi } from 'vitest';
import { GET } from '@/app/api/admin/feed-quality/route';

const { find } = vi.hoisted(() => ({ find: vi.fn() }));
vi.mock('@/lib/api-auth', () => ({ requireAdmin: async () => ({ userId: 'operator' }) }));
vi.mock('@/lib/mongodb', () => ({ default: async () => undefined }));
vi.mock('@/lib/models/Event', () => ({ default: { find } }));

it('keeps every quality queue public and lets the operator review pairs beyond the first page', async () => {
  const base = { category: ['AI/ML'], isTechEvent: false, city: 'Bengaluru', venue: 'Engineering Hall' };
  const sightings = Array.from({ length: 13 }, (_, i) => {
    const day = String(i + 1).padStart(2, '0');
    const title = 'Developer Forum ' + (i + 1);
    return [
      { ...base, _id: 'calendar-' + day, title, source: 'devevents', startDateTime: new Date(`2090-12-${day}T00:00:00Z`) },
      { ...base, _id: 'meetup-' + day, title, source: 'meetup', startDateTime: new Date(`2090-12-${day}T04:00:00Z`), sourceUrl: 'https://meetup.com/example/' + day },
    ];
  }).flat();
  const rows = [
    ...sightings,
    { ...sightings[0], title: 'Private sentinel', visibility: 'private' },
    { ...sightings[0], title: 'Pending sentinel', visibility: 'pending' },
    { ...sightings[0], title: 'Deleted sentinel', deletedAt: new Date() },
  ];
  find.mockImplementation(filter => ({
    lean: async () => rows.filter(sift(filter as Parameters<typeof sift>[0])),
  }));
  const read = async (page: number) =>
    (await GET(new NextRequest(`https://pulseblr.test/api/admin/feed-quality?duplicatePage=${page}`))).json();
  const first = await read(1);
  const last = await read(2);
  expect(first.corpus.upcoming).toBe(26);
  expect(JSON.stringify(first)).not.toContain('sentinel');
  expect(first.duplicates).toMatchObject({ page: 1, pageCount: 2, pairs: 13, rows: 26 });
  expect(first.duplicates.sample).toHaveLength(12);
  expect(last.duplicates.sample).toEqual([[
    expect.objectContaining({ id: 'calendar-13', timeKnown: false }),
    expect.objectContaining({ id: 'meetup-13', sourceUrl: 'https://meetup.com/example/13', venue: 'Engineering Hall', timeKnown: true }),
  ]]);
  expect((await read(99)).duplicates).toEqual(last.duplicates);
});
