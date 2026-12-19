import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { districtSlugDate, scrapeDistrict } from '../lib/scrapers/adapters/district';

const index = 'https://cdn.district.in/sitemap/sitemap-events.xml';
const child = 'https://cdn.district.in/sitemap/event-detail-pages.xml';
const genres = 'https://cdn.district.in/sitemap/event-genre-city-pages.xml';
const root = 'https://www.district.in/events/';
const detail = root + 'compiler-meetup-bengaluru-jan20-2027-buy-tickets';
const conference = root + 'systems-conference-buy-tickets';
const sitemap = (...urls: string[]) => urls.map(url => '<loc>' + url + '</loc>').join('');
const page = (...events: unknown[]) => '<script type="application/ld+json">' +
  JSON.stringify({ '@type': 'ItemList', itemListElement: events.map(item => ({ '@type': 'ListItem', item })) }) +
  '</script>';
const venue = (city: string) => ({ '@type': 'Place', name: 'KARNATAKA TRADE PROMOTION ORGANISATION',
  address: { '@type': 'PostalAddress', addressLocality: city } });
const listing = {
  '@type': 'Event', name: 'Compiler meetup', url: detail, location: venue('Bengaluru'),
  startDate: '2027-01-20T03:30:00Z', endDate: '2027-01-20T11:30:00Z',
};

describe('District Bengaluru discovery', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-16T02:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('reads the advertised CDN and uses verified conference dates without guessing from undated slugs', async () => {
    const other = { ...listing, name: 'Systems Conference', url: conference };
    const get = vi.fn()
      .mockResolvedValueOnce(new Response(sitemap(child, genres)))
      .mockResolvedValueOnce(new Response(sitemap(detail, conference)))
      .mockResolvedValueOnce(new Response(page(
        other, listing,
        { ...other, name: 'Remote city', location: venue('Mumbai') },
        { ...other, name: 'No date', endDate: undefined },
        { ...other, name: 'Untrusted', url: 'https://outside.example/events/pretend-buy-tickets' },
        { ...other, name: 'Grace Hopper Celebration India 2027 | GHCI 27',
          url: root + 'grace-hopper-celebration-india-ghci-2027-buy-tickets' },
      )))
      .mockResolvedValueOnce(new Response(page(listing,
        { ...listing, name: 'Last year', startDate: '2025-12-01', endDate: '2025-12-02' })));
    vi.stubGlobal('fetch', get);
    const result = await scrapeDistrict();
    expect(result.errors).toEqual([]);
    expect(result.events.map(row => row.title)).toEqual(['Compiler meetup', 'Systems Conference']);
    expect(get.mock.calls.map(([url]) => url)).toEqual([index, child,
      root + 'conferences-in-bengaluru-book-tickets', detail]);
  });

  it('stops before any detail work when the conference directory refuses access', async () => {
    const get = vi.fn()
      .mockResolvedValueOnce(new Response(sitemap(child, genres)))
      .mockResolvedValueOnce(new Response(sitemap(detail)))
      .mockResolvedValueOnce(new Response('', { status: 403 }));
    vi.stubGlobal('fetch', get);
    expect((await scrapeDistrict()).errors[0]).toContain('HTTP 403');
    expect(get).toHaveBeenCalledTimes(3);
  });

  it('keeps verified conferences when the same page is refused as a detail and stops the pool', async () => {
    const get = vi.fn()
      .mockResolvedValueOnce(new Response(sitemap(child, genres)))
      .mockResolvedValueOnce(new Response(sitemap(detail, detail.replace('compiler', 'data'))))
      .mockResolvedValueOnce(new Response(page(listing)))
      .mockResolvedValueOnce(new Response('', { status: 403 }));
    vi.stubGlobal('fetch', get);
    const result = await scrapeDistrict();
    expect(result.events.map(row => row.sourceUrl)).toEqual([detail]);
    expect(result.errors).toEqual([expect.stringContaining('HTTP 403 — skipped 1')]);
    expect(get).toHaveBeenCalledTimes(4);
  });

  it('rejects nonexistent dates while retaining leap days', () => {
    expect(districtSlugDate('-feb29-2027-buy-tickets')).toBeNull();
    expect(districtSlugDate('-feb29-2028-buy-tickets')?.toISOString()).toBe('2028-02-29T18:30:00.000Z');
  });
});
