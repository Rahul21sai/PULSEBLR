import { afterEach, describe, expect, it, vi } from 'vitest';
import { calendarLinks, prioritizeEditions, discoverFlagships, readEdition, resolveFocus } from '@/lib/scrapers/adapters/flagship';
import { searchFlagships } from '@/lib/scrapers/flagship-search';
import { safeFetch } from '@/lib/security/safe-fetch';
import { resolveCompanies } from '@/lib/companies/resolve';
import { reviewedEditionFor } from '@/lib/scrapers/adapters/reviewed-events';

vi.mock('@/lib/security/safe-fetch', () => ({ safeFetch: vi.fn() }));
vi.mock('@/lib/scrapers/flagship-search', async importOriginal => ({
  ...await importOriginal<typeof import('@/lib/scrapers/flagship-search')>(),
  searchFlagships: vi.fn(),
}));
afterEach(() => vi.resetAllMocks());

const now = new Date('2026-12-14T06:00:00Z');
const calendar = 'https://www.ibm.com/events/';
const edition = calendar + 'engineering-summit-bengaluru-2027';
const symposium = {
  '@type': 'Event',
  name: 'Engineering Summit',
  startDate: '2027-02-01',
  location: { name: 'Conrad Bengaluru', address: { addressLocality: 'Bengaluru' } },
  organizer: { name: 'IBM' },
  url: edition,
};
const jsonld = (data: unknown) => '<script type="application/ld+json">' + JSON.stringify(data) + '</script>';

describe('Bengaluru organizer discovery', () => {
  it('retains the live MLDS clock and matches the reviewed conference even with its abbreviated title', () => {
    const url = 'https://mlds.analyticsindiamag.com/ai-conference-bangalore-2027';
    const [edition] = readEdition(jsonld({ ...symposium, url, name: 'MLDS 2027 Bengaluru', organizer: 'AIM Media House',
      description: 'Agentic AI conference', startDate: '2027-03-16T09:00:00+05:30' }), url, now);
    expect(edition.startDateTime.toISOString()).toBe('2027-03-16T03:30:00.000Z');
    expect(reviewedEditionFor(edition)).toBe('reviewed:mlds-bengaluru-2027');
  });

  it('uses only the Bengaluru MLDS edition link, excluding speaker biographies and other stops', () => {
    const root = 'https://mlds.analyticsindiamag.com/';
    expect(calendarLinks('<a href="/speakers/example">Bengaluru</a><a href="/ai-conference-hyderabad-2027">Event</a>' +
      '<a href="/ai-conference-bangalore-2027">Local edition</a>', root))
      .toEqual([root + 'ai-conference-bangalore-2027']);
  });

  it('checks local directory editions even when public search stops and never follows sponsors or disabled links', async () => {
    const root = 'https://events.linuxfoundation.org/';
    const link = root + 'cloud-india/';
    const card = (name: string, place: string) =>
      '<div class="event"><h2 class="event-title"><a href="/' + name + '/">Cloud</a></h2>' +
      '<p class="event-meta"><span class="country">' + place + '</span></p><a href="/sponsor/">Sponsor</a></div>';
    vi.mocked(searchFlagships).mockResolvedValue({
      provider: 'gdelt', attempted: 1, planned: 19, failed: 1, urls: [], retries: 0, searchErrors: ['query 1: HTTP 429'],
    });
    vi.mocked(safeFetch).mockImplementation(async url => ({
      body: url === root ? card('disabled', 'Bengaluru') + card('cloud-india', 'Bangalore') + card('other', 'Delhi')
        : jsonld({ ...symposium, url: link, organizer: 'Linux Foundation' }),
      finalUrl: url, status: 200, truncated: false, contentType: 'text/html',
    }));
    const { report, result } = await discoverFlagships(now, {}, url => url.startsWith(root) && !url.includes('disabled'));
    expect(report.directories).toEqual({ planned: 1, completed: 1, leads: 1 });
    expect(result.events).toMatchObject([{ sourceUrl: link }]);
    expect(result.errors[0]).toContain('HTTP 429');
    expect(vi.mocked(safeFetch).mock.calls.map(args => args[0])).toEqual([root, link]);
  });

  it('uses reviewed aliases for focused searches and never attributes a platform query to a host', () => {
    expect(resolveFocus('AWS')).toEqual({ company: 'Amazon' });
    expect(resolveFocus(undefined, 'BIEC').venue).toMatch(/International Exhibition Centre/);
    expect(() => resolveFocus('Missing brand')).toThrow();
    expect(() => resolveFocus('Amazon', 'BIEC')).toThrow();
    expect(resolveCompanies({ tags: ['kw:Amazon'], organizer: 'A city club' })).toEqual([]);
    expect(resolveCompanies({ organizer: 'Red Hat' })).toEqual(['Red Hat']);
    expect(resolveCompanies({ organizer: 'Broadcom' })).toEqual(['Broadcom']);
  });

  it('gives current and upcoming editions the small read budget before old archive pages', () => {
    const links = ['bangalore-2019', 'summit', '2027/blr', 'day-2026', 'old-2018', 'user-202645']
      .map(path => calendar + path);
    expect(prioritizeEditions(links, now)).toEqual([2, 3, 1, 5, 0, 4].map(i => links[i]));
  });

  it('uses city evidence on the matching card only and cleans tracking links', () => {
    expect(calendarLinks(
      '<article>Delhi <a href="/events/cloud">Tech conference</a></article>' +
      '<article>Bangalore <a href="/events/local?utm_source=social">Data forum</a></article>' +
      '<div><h3>Bengaluru</h3><a href="/events/embedded">Embedded conference</a></div>' +
      '<li>BLR <a href="/events/staff">Employees only</a></li>' +
      '<li>Bengaluru <a href="/events/private?token=abc">Data forum</a></li>', calendar
    )).toEqual([calendar + 'local', calendar + 'embedded']);
  });

  it('preserves unknowns and keeps only the edition URL even when offers contain unrelated links', () => {
    const rows = readEdition(jsonld({
      ...symposium, offers: { price: 'TBA', url: 'https://unknown.org/tickets/personal' },
      image: 'https://unknown.org/pixel', '@id': 'some-id',
    }), edition, now);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      sourceUrl: edition, applyLink: edition, dateOnlyStart: true,
      isFree: null, sourceEventId: undefined, imageUrl: undefined,
    });
  });

  it.each([
    { startDate: '2026-12-14' },
    { eventStatus: 'https://schema.org/EventCancelled' },
    { eventStatus: 'https://schema.org/EventPostponed' },
    { eventAttendanceMode: 'https://schema.org/OnlineEventAttendanceMode' },
    { location: { name: 'Bengaluru' } },
    { location: { name: 'TBD', address: { addressLocality: 'Bengaluru' } } },
    { location: { name: 'Conrad Bengaluru', address: { addressLocality: 'Pune' } } },
    { name: 'Cocktail party at Conrad Bengaluru' },
    { description: 'By invitation only' },
    { description: 'Email someone@example.com' },
    { offers: { availability: 'https://schema.org/SoldOut' } },
    { organizer: undefined },
    { url: calendar + 'other-2027' },
  ])('holds unsupported or restricted edition %j', update => {
    expect(readEdition(jsonld({ ...symposium, ...update }), edition, now)).toEqual([]);
  });

  it('requires an open edition and rejects conflicting sessions', () => {
    expect(readEdition('<p>Registration closed</p>' + jsonld(symposium), edition, now)).toEqual([]);
    const other = { ...symposium, startDate: '2027-05-01' };
    expect(readEdition(jsonld([symposium, other]), edition, now)).toEqual([]);
  });

  it('fetches each official edition once, with off-domain links held for review', async () => {
    const article = 'https://news.example.org/summit';
    vi.mocked(searchFlagships).mockResolvedValue({
      provider: 'gdelt', attempted: 1, planned: 1, failed: 0, urls: [article, edition],
      retries: 0, searchErrors: [],
    });
    vi.mocked(safeFetch).mockImplementation(async (url, options) => {
      expect(options?.allowRedirect?.(new URL('https://www.ibm.com.external.org/'))).toBe(false);
      expect(options?.allowRedirect?.(new URL('https://www.ibm.com/redirect/abc'))).toBe(false);
      const body = url === calendar ? '<a href="' + edition + '">Bengaluru</a>' : jsonld(symposium);
      return { body, finalUrl: url, status: 200, truncated: false, contentType: 'text/html' };
    });
    const { result, report } = await discoverFlagships(now, { company: 'IBM' }, () => true);
    expect(vi.mocked(safeFetch).mock.calls.map(call => call[0])).toEqual([calendar, edition]);
    expect(result.events).toHaveLength(1);
    expect(report.review).toEqual([article]);
  });

  it('accepts the GitHub calendar root without widening its trusted path', async () => {
    vi.mocked(searchFlagships).mockResolvedValue({
      provider: 'gdelt', planned: 1, attempted: 1, failed: 0, retries: 0, searchErrors: [], urls: [],
    });
    vi.mocked(safeFetch).mockImplementation(async (url, options) => {
      expect(options?.allowRedirect?.(new URL('https://github.com/resources/events-elsewhere'))).toBe(false);
      expect(options?.allowRedirect?.(new URL('https://github.com/resources/events/bengaluru'))).toBe(true);
      return { body: '<h1>Events</h1>', finalUrl: url, status: 200, truncated: false, contentType: 'text/html' };
    });
    const { report } = await discoverFlagships(now, { company: 'GitHub' }, () => true);
    expect(report).toMatchObject({ calendars: 1, failedCalendars: 0 });
  });

  it('tries the publisher summit calendar when the global feed exceeds the byte cap', async () => {
    const backup = 'https://events.datadoghq.com/summits/';
    vi.mocked(searchFlagships).mockResolvedValue({
      provider: 'gdelt', planned: 1, attempted: 1, failed: 0, retries: 0, searchErrors: [], urls: [],
    });
    vi.mocked(safeFetch).mockImplementation(async url => ({
      body: '<h1>Summits</h1>', finalUrl: url, status: 200, truncated: url !== backup, contentType: 'text/html',
    }));
    const focus = { company: 'Datadog' };
    const { report } = await discoverFlagships(now, focus, () => true);
    expect(report).toMatchObject({ alternateCalendars: ['Datadog'], failedCalendars: 0 });
    const disabled = await discoverFlagships(now, focus, url => url !== backup);
    expect(disabled.report).toMatchObject({ alternateCalendars: [], unavailable: ['Datadog (oversize)'] });
    expect(vi.mocked(safeFetch).mock.calls.filter(([url]) => url === backup)).toHaveLength(1);
  });

  it('keeps official editions and reports provider errors when public search is unavailable', async () => {
    vi.mocked(searchFlagships).mockResolvedValue({
      provider: 'gdelt', attempted: 1, planned: 1, failed: 1, urls: [],
      retries: 1, searchErrors: ['query 1: HTTP 503'],
    });
    vi.mocked(safeFetch).mockImplementation(async url => ({
      body: url === calendar ? '<a href="' + edition + '">Bengaluru</a>' : jsonld(symposium),
      finalUrl: url, status: 200, truncated: false, contentType: 'text/html',
    }));
    const { result, report } = await discoverFlagships(now, { company: 'IBM' }, () => true);
    expect(result.events).toHaveLength(1);
    expect(report).toMatchObject({ failed: 1, searchErrors: ['query 1: HTTP 503'], retries: 1 });
    expect(result.errors).toContain('Incomplete public search coverage (query 1: HTTP 503)');
  });
});
