import { afterEach, describe, expect, it, vi } from 'vitest';
import { BENGALURU_COMPANIES } from '@/lib/companies/bengaluru';
import { BENGALURU_VENUES } from '@/lib/companies/venues';
import { cleanSearchUrl, planFlagshipQueries, searchFlagships } from '@/lib/scrapers/flagship-search';

const now = new Date('2026-12-24T18:30:00Z');

describe('flagship search planning', () => {
  it('gives each local employer one owner across canonical names and aliases', () => {
    for (const name of ['Siemens EDA', 'Siemens Healthineers', 'Saankhya Labs']) {
      expect(BENGALURU_COMPANIES.filter(row => row.name === name || row.aliases?.includes(name))
        .map(row => row.name)).toEqual([name]);
    }
  });

  it('covers the whole directory and all venue aliases in 14 daily batches across New Year', () => {
    const days = Array.from({ length: 14 }, (_, offset) =>
      planFlagshipQueries({ now: new Date(+now + offset * 86_400_000) }));
    const terms = new Set<string>();
    for (const queries of days) {
      expect(queries.length).toBeLessThanOrEqual(20);
      expect(queries.some(query => query.includes('ballroom OR convention'))).toBe(true);
      expect(queries.some(query => query.includes('roadshow') && !/20\d\d/.test(query))).toBe(true);
      for (const query of queries) {
        expect(query.length).toBeLessThanOrEqual(245);
        expect(query).toContain('(Bengaluru OR Bangalore OR BLR)');
        const selector = query.split(' (Bengaluru OR')[0];
        for (const name of selector.replace(/[()"]/g, '').split(' OR ')) terms.add(name);
      }
    }
    for (const row of [...BENGALURU_COMPANIES, ...BENGALURU_VENUES]) {
      expect(terms.has(row.name.length < 3 ? row.name + ' India' : row.name), row.name).toBe(true);
    }
    for (const venue of BENGALURU_VENUES) {
      for (const alias of venue.aliases ?? []) expect(terms.has(alias), alias).toBe(true);
    }
  });

  it('uses IST midnight for both the day and the pair of search years', () => {
    const yesterday = planFlagshipQueries({ now: new Date('2026-12-31T18:29:59Z') });
    const today = planFlagshipQueries({ now: new Date('2026-12-31T18:30:00Z') });
    expect(yesterday[0]).toContain('(2026 OR 2027)');
    expect(today[0]).toContain('(2027 OR 2028)');
    expect(today).toEqual(planFlagshipQueries({ now: new Date('2027-01-01T18:29:59Z') }));
  });

  it('limits focused queries to the canonical target and its aliases', () => {
    const company = planFlagshipQueries({ now, company: 'Amazon' });
    expect(company).toHaveLength(1);
    expect(company[0]).toContain('Amazon OR AWS OR "Amazon Web Services"');
    expect(company[0]).toContain('"developer day"');
    const venue = planFlagshipQueries({ now, venue: 'JW Marriott Hotel Bengaluru' });
    expect(venue[0]).toContain('"JW Marriott Bangalore"');
    expect(venue[1]).toContain('("Grand Ballroom" OR Sapphire) "JW Marriott Hotel Bengaluru"');
    expect(planFlagshipQueries({ now, company: 'site:example.org' })).toEqual([]);
    expect(planFlagshipQueries({ now, venue: 'unknown venue' })).toEqual([]);
  });

  it('searches each room together with the actual venue and keeps GDELT groups flat', () => {
    for (const place of BENGALURU_VENUES) {
      const queries = planFlagshipQueries({ now, venue: place.name });
      for (const room of place.rooms ?? []) {
        expect(queries.some(query => query.includes(room) && query.includes(place.name)), room).toBe(true);
      }
      for (const query of queries) {
        expect(query.length).toBeLessThanOrEqual(245);
        expect(query).not.toMatch(/\([^)]*\(/);
      }
    }
  });
});

describe('search links', () => {
  it('discards fragments and tracking without turning private links into public URLs', () => {
    expect(cleanSearchUrl('https://EXAMPLE.org/summit/2027?utm_campaign=abc&fbclid=xyz#agenda'))
      .toBe('https://example.org/summit/2027');
    for (const url of [
      'http://example.org/summit', '/events', 'https://staff:pass@example.org/events',
      'https://localhost/events', 'https://[::1]/events', 'https://2130706433/events',
      'https://example.org:8080/events', 'https://outlook.office.com/search', 'https://us02web.zoom.us/j/123',
      'https://example.org/events?token=abc', 'https://example.org/events?id=42&utm_source=test',
      'https://example.org/%6aoin/123', 'https://example.org/ticket/secret', 'https://example.org/user%40mail.com',
    ]) expect(cleanSearchUrl(url), url).toBeUndefined();
  });
});

describe('flagship search providers', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('paces GDELT, stops at throttling and retains deduplicated leads from earlier queries', async () => {
    vi.useFakeTimers();
    vi.stubEnv('BRAVE_SEARCH_API_KEY', '');
    const url = 'https://example.org/summit';
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ articles: [{ url }, { url: url + '?utm_source=web' }, {}] }))
      .mockResolvedValueOnce(new Response(null, { status: 429 }));
    vi.stubGlobal('fetch', fetchMock);
    const result = searchFlagships({ now });
    await vi.advanceTimersByTimeAsync(5199);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [request, init] = fetchMock.mock.calls[0];
    expect(request.origin + request.pathname).toBe('https://api.gdeltproject.org/api/v2/doc/doc');
    expect(request.searchParams.get('mode')).toBe('artlist');
    expect(request.searchParams.get('query')).toBe(planFlagshipQueries({ now })[0]);
    expect(init.redirect).toBe('error');
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toEqual({
      provider: 'gdelt', planned: planFlagshipQueries({ now }).length, attempted: 2, failed: 1, urls: [url],
    });
  });

  it('sends the Brave key only in the API header and consumes web results only', async () => {
    vi.stubEnv('BRAVE_SEARCH_API_KEY', 'fake-secret');
    const url = 'https://example.org/expo';
    const fetchMock = vi.fn().mockResolvedValue(Response.json({
      web: { results: [{ url }, { url: url + '/fake-secret' }, { url: url + '?tk=abc' }] },
      articles: [{ url: 'https://example.org/other' }],
    }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await searchFlagships({ now, company: 'Amazon' });
    const [request, init] = fetchMock.mock.calls[0];
    expect(request.origin + request.pathname).toBe('https://api.search.brave.com/res/v1/web/search');
    expect(request.searchParams.get('q')).toContain('AWS');
    expect(request.href).not.toContain('fake-secret');
    expect(init.headers['X-Subscription-Token']).toBe('fake-secret');
    expect(init.redirect).toBe('error');
    expect(result).toEqual({ provider: 'brave', planned: 1, attempted: 1, failed: 0, urls: [url] });
  });

  it.each([
    ['upstream error', 1],
    ['{"error":"bad query"}', 1],
    ['{}', 0],
    ['{"articles":[]}', 0],
  ] as const)('distinguishes malformed and empty GDELT responses: %s', async (body, failed) => {
    vi.stubEnv('BRAVE_SEARCH_API_KEY', '');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body)));
    expect(await searchFlagships({ now, company: 'Amazon' })).toMatchObject({ failed, urls: [] });
  });

  it('continues to the last scheduled query after zero matches', async () => {
    vi.useFakeTimers();
    vi.stubEnv('BRAVE_SEARCH_API_KEY', 'fake-secret');
    vi.stubGlobal('fetch', vi.fn(async (request: URL) => Response.json({
      type: 'search', query: { original: request.searchParams.get('q') },
    })));
    const result = searchFlagships({ now });
    await vi.runAllTimersAsync();
    const planned = planFlagshipQueries({ now }).length;
    expect(await result).toMatchObject({ attempted: planned, planned, failed: 0, urls: [] });
  });
});
