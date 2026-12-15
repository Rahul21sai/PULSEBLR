import { afterEach, describe, expect, it, vi } from 'vitest';
import { BENGALURU_COMPANIES } from '@/lib/companies/bengaluru';
import { BENGALURU_VENUES } from '@/lib/companies/venues';
import { safeFetch } from '@/lib/security/safe-fetch';
import { newsLeads, cleanSearchUrl, planFlagshipQueries, searchFlagships } from '@/lib/scrapers/flagship-search';

vi.mock('@/lib/security/safe-fetch', () => ({ safeFetch: vi.fn() }));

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
        expect(query.split(/\s+/).length).toBeLessThanOrEqual(50); // Brave Search word limit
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

  it('extracts only recent, public, local tech event leads from the news feed', () => {
    const item = (title: string, link: string, age = 0) =>
      '<item><title>' + title + '</title><pubDate>' + new Date(+now - age * 86400000).toUTCString() +
      '</pubDate><link><![CDATA[' + link + ']]></link></item>';
    const title = 'Bengaluru engineering summit';
    const lead = 'https://example.org/summit';
    const wrapper = 'http://www.bing.com/news/apiclick.aspx?ref=FexRss&url=';
    const xml = '<rss><channel>' + [
      item(title, wrapper + encodeURIComponent(lead + '?utm_campaign=ad')),
      item(title, lead), item(title, wrapper + encodeURIComponent('http://127.0.0.1')),
      item(title, 'https://example.org/login'), item(title, lead + '/old', 22),
      item('Bengaluru concert', lead + '/concert'), item('Delhi tech conference', lead + '/elsewhere'),
    ].join('') + '</channel></rss>';
    expect(newsLeads(xml, now)).toEqual([lead]);
    expect(() => newsLeads('<html>unavailable</html>', now)).toThrow();
  });

  it('stops the primary search on refusal and records backup coverage separately', async () => {
    vi.useFakeTimers();
    vi.stubEnv('BRAVE_SEARCH_API_KEY', '');
    const primary = vi.fn().mockResolvedValue(new Response(null, { status: 429 }));
    vi.stubGlobal('fetch', primary);
    vi.mocked(safeFetch).mockResolvedValueOnce({
      status: 200, contentType: 'application/rss+xml', body: '<rss><channel /></rss>', truncated: false, finalUrl: '',
    }).mockResolvedValueOnce({
      status: 403, contentType: 'text/html', body: 'private body', truncated: false, finalUrl: '',
    });
    const result = searchFlagships({ now, newsFallback: true });
    await vi.runAllTimersAsync();
    expect(await result).toMatchObject({ provider: 'gdelt', attempted: 1, failed: 1, urls: [],
      news: { planned: 4, completed: 1, leads: 0, failure: 'HTTP 403' } });
    expect(primary).toHaveBeenCalledTimes(1);
    expect(vi.mocked(safeFetch)).toHaveBeenCalledTimes(2);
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
      searchErrors: ['query 2: HTTP 429'], retries: 0,
    });
  });

  it('honors a short throttle window exactly once and stops on renewed refusal', async () => {
    vi.useFakeTimers();
    vi.stubEnv('BRAVE_SEARCH_API_KEY', '');
    const get = vi.fn(async () => new Response(null, { status: 429, headers: { 'Retry-After': '9' } }));
    vi.stubGlobal('fetch', get);
    const result = searchFlagships({ now, company: 'Amazon' });
    await vi.advanceTimersByTimeAsync(8999);
    expect(get).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toMatchObject({ failed: 1, retries: 1, attempted: 1 });
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('recovers a rate-limited public search when the provider permits it', async () => {
    vi.useFakeTimers();
    vi.stubEnv('BRAVE_SEARCH_API_KEY', '');
    const get = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': '3' } }))
      .mockResolvedValueOnce(Response.json({ articles: [{ url: 'https://example.org/day' }] }));
    vi.stubGlobal('fetch', get);
    const result = searchFlagships({ now, company: 'Amazon' });
    await vi.advanceTimersByTimeAsync(5199);
    expect(get).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toMatchObject({ failed: 0, retries: 1, urls: ['https://example.org/day'] });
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
    expect(result).toEqual({
      provider: 'brave', planned: 1, attempted: 1, failed: 0, urls: [url], searchErrors: [], retries: 0,
    });
  });

  it('retries a transient error at the later of the provider interval and Retry-After', async () => {
    vi.useFakeTimers();
    vi.stubEnv('BRAVE_SEARCH_API_KEY', '');
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 503, headers: { 'Retry-After': '7' } }))
      .mockResolvedValueOnce(Response.json({ articles: [{ url: 'https://example.org/summit' }] }));
    vi.stubGlobal('fetch', fetchMock);
    const result = searchFlagships({ now, company: 'Amazon' });
    await vi.advanceTimersByTimeAsync(6999);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(await result).toMatchObject({
      attempted: 1, failed: 0, retries: 1, searchErrors: [], urls: ['https://example.org/summit'],
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('stops on a long Retry-After instead of sending more requests before it expires', async () => {
    vi.stubEnv('BRAVE_SEARCH_API_KEY', '');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, {
      status: 503, headers: { 'Retry-After': '60' },
    })));
    expect(await searchFlagships({ now })).toMatchObject({
      attempted: 1, failed: 1, retries: 0, searchErrors: ['query 1: HTTP 503'],
    });
  });

  it('continues after one rejected query and stops on a plain text GDELT throttle', async () => {
    vi.useFakeTimers();
    vi.stubEnv('BRAVE_SEARCH_API_KEY', '');
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('The following keyword is too short: ABC'))
      .mockResolvedValueOnce(Response.json({ articles: [{ url: 'https://example.org/summit' }] }))
      .mockResolvedValueOnce(new Response('Please limit requests to one every five seconds'));
    vi.stubGlobal('fetch', fetchMock);
    const result = searchFlagships({ now });
    await vi.runAllTimersAsync();
    expect(await result).toMatchObject({
      attempted: 3, failed: 2, retries: 0, urls: ['https://example.org/summit'],
      searchErrors: ['query 1: query rejected', 'query 3: rate limited'],
    });
  });

  it('does not count retries as searches or exhaust the whole budget during an outage', async () => {
    vi.useFakeTimers();
    vi.stubEnv('BRAVE_SEARCH_API_KEY', 'fake-secret');
    const fetchMock = vi.fn().mockRejectedValue(new Error('network failure with fake-secret'));
    vi.stubGlobal('fetch', fetchMock);
    const result = searchFlagships({ now });
    await vi.runAllTimersAsync();
    expect(await result).toMatchObject({
      attempted: 2, failed: 2, retries: 2, urls: [],
      searchErrors: ['query 1: network error', 'query 2: network error'],
    });
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('reserves a request for every planned query before retrying intermittent errors', async () => {
    vi.useFakeTimers();
    vi.stubEnv('BRAVE_SEARCH_API_KEY', 'fake-secret');
    const days = Array.from({ length: 14 }, (_, i) => ({ now: new Date(+now + i * 86_400_000) }));
    const [busiest] = days.sort((a, b) => planFlagshipQueries(b).length - planFlagshipQueries(a).length);
    const planned = planFlagshipQueries(busiest);
    const seen = new Set<string>();
    let requests = 0;
    vi.stubGlobal('fetch', vi.fn(async (url: URL) => {
      seen.add(url.searchParams.get('q')!);
      return requests++ % 3 === 0 ? new Response(null, { status: 503 }) : Response.json({ web: { results: [] } });
    }));
    const result = searchFlagships(busiest);
    await vi.runAllTimersAsync();
    const report = await result;
    expect([...seen]).toEqual(planned);
    expect(requests).toBeLessThanOrEqual(20);
    expect(report.attempted).toBe(planned.length);
    expect(report.retries).toBe(requests - planned.length);
  });

  it('does not retry or expose a rejected Brave credential or upstream body', async () => {
    vi.stubEnv('BRAVE_SEARCH_API_KEY', 'fake-secret');
    const fetchMock = vi.fn().mockResolvedValue(new Response('invalid fake-secret', { status: 403 }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await searchFlagships({ now });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ provider: 'brave', attempted: 1, failed: 1, retries: 0, searchErrors: ['query 1: HTTP 403'] });
    expect(JSON.stringify(result)).not.toContain('fake-secret');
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
