import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchJson, fetchText } from '../lib/scrapers/core/http';
import { COMPANY_EVENT_PAGES, scrapeCompanyPage } from '../lib/scrapers/adapters/universal';
import { awsCalendar, companyFeedLeads, NVIDIA_FEED, REACTOR_FEEDS, ZOHO_FEED } from '../lib/scrapers/adapters/company-calendars';
import { safeFetch } from '../lib/security/safe-fetch';

vi.mock('../lib/security/safe-fetch', () => ({ safeFetch: vi.fn() }));

vi.mock('../lib/scrapers/core/http', async importOriginal => ({
  ...await importOriginal<typeof import('../lib/scrapers/core/http')>(),
  fetchText: vi.fn(), fetchJson: vi.fn(),
}));

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

function page(organizer: string, html: string) {
  vi.mocked(fetchText).mockResolvedValueOnce(html);
  return scrapeCompanyPage(COMPANY_EVENT_PAGES.find(p => p.organizer === organizer)!);
}

describe('official company calendars', () => {
  const now = new Date('2026-12-20T00:00:00Z');
  const path = '/events/ai_conclave/';
  const aws = { itemMetaLocation: 'Bengaluru', itemTitle: 'AI Conclave', itemMetaDate: '2027-01-21',
    itemCTALink: path, itemPublishedDate: '2026-11-03' };
  const awsHtml = '<script type="application/json">' + JSON.stringify({ data: { items: [
    { fields: aws }, { fields: aws }, { fields: { ...aws, itemMetaLocation: 'Delhi', itemCTALink: '/events/delhi/' } },
  ] } }) + '</script>';
  const url = 'https://aws.amazon.com' + path;
  const edition = '<div><h1 data-rg-n="HeadingText">AWS AI Conclave 2027</h1>' +
    '<p data-rg-n="SubheadingText">January 21, 2027 | Sheraton Grand Bengaluru</p></div>' +
    '<a href="https://apj.awsevents.com/sites/aws-event">Register now</a>';
  const response = { body: edition, status: 200, finalUrl: url, contentType: 'text/html', truncated: false };

  it('checks the AWS local card against the edition and never treats publication time as a start', async () => {
    vi.mocked(safeFetch).mockResolvedValueOnce(response);
    expect(await awsCalendar(awsHtml, [], [], () => true, now)).toMatchObject([{
      title: 'AWS AI Conclave 2027', dateOnlyStart: true, venue: 'Sheraton Grand Bengaluru',
      sourceUrl: url, startDateTime: new Date('2027-01-21T00:00:00+05:30'), isFree: null,
    }]);
    expect(await awsCalendar(awsHtml, [], [], () => false, now)).toEqual([]);
    expect(safeFetch).toHaveBeenCalledTimes(1);
  });

  it('holds conflicting AWS dates and stops on a refusal', async () => {
    const errors: string[] = [];
    const review: string[] = [];
    vi.mocked(safeFetch).mockResolvedValueOnce({ ...response, body: edition.replace('January 21', 'January 22') })
      .mockResolvedValueOnce({ ...response, status: 429 });
    expect(await awsCalendar(awsHtml, errors, review, () => true, now)).toEqual([]);
    expect(review).toEqual([url]);
    expect(await awsCalendar(awsHtml, errors, review, () => true, now)).toEqual([]);
    expect(errors).toEqual(['AWS edition HTTP 429']);
  });

  it('reads both publishers’ own date formats and holds third-party listings for review', () => {
    const event = { title: 'Cloud Summit', location: 'Bangalore, India', startDate: '01/15/27',
      url: 'https://example.org/edition?utm_source=calendar' };
    expect(companyFeedLeads(NVIDIA_FEED, [event, { ...event, startDate: '2023-09-26', url: 'https://example.org/old' },
      { ...event, location: 'Delhi', url: 'https://example.org/delhi' }], now)).toEqual(['https://example.org/edition']);
    const row = { title: event.title, eventEndDate: '15-01-2027', city: ' Bangalore', learnMoreLink: event.url };
    expect(companyFeedLeads(ZOHO_FEED, { eventLists: [row] }, now)).toEqual(['https://example.org/edition']);
    expect(() => companyFeedLeads(ZOHO_FEED, { eventLists: [] }, now)).toThrow();
    expect(() => companyFeedLeads(NVIDIA_FEED, [{ ...event, startDate: '02/30/27' }], now)).toThrow();
  });

  it('checks both Reactor city spellings and deduplicates first-party local review links', async () => {
    const item = { title: 'Cloud labs', location: 'Bangalore', startDateTimeUtc: '2030-01-10T12:00:00Z',
      primaryRegistrationUrl: 'https://developer.microsoft.com/reactor/events/1234' };
    for (const url of REACTOR_FEEDS) {
      expect(companyFeedLeads(url, { items: [], totalItems: 0 })).toEqual([]);
      expect(() => companyFeedLeads(url, { items: [], totalItems: 1 })).toThrow();
      vi.mocked(safeFetch).mockResolvedValueOnce({ status: 200, finalUrl: url, truncated: false,
        body: JSON.stringify({ items: [item, { ...item, location: 'Shanghai' }], totalItems: 2 }), contentType: 'application/json' });
    }
    const result = await scrapeCompanyPage(COMPANY_EVENT_PAGES.find(page => page.organizer === 'Microsoft Reactor')!);
    expect(result.errors).toEqual([]);
    expect(result.review).toEqual([item.primaryRegistrationUrl]);
    expect(result.events).toEqual([]);
  });

  it('distinguishes an overseas tour from unreadable pages and missed local events', async () => {
    const tour = '<main>Upcoming events <a href="/events/tour">London January 20, 2030</a></main>';
    expect((await page('Docker', tour)).errors).toEqual([]);
    expect(fetchText).toHaveBeenCalledTimes(1);
    for (const html of [tour.replace('London', 'Bengaluru'), 'Events loading...', 'Access denied']) {
      expect((await page('Docker', html)).errors).toHaveLength(1);
    }
    vi.mocked(fetchText).mockRejectedValueOnce(new Error('HTTP 403'));
    expect((await scrapeCompanyPage({ organizer: 'Example', url: 'https://example.org/' })).errors[0]).toContain('403');
  });

  it('keeps the reviewed Atlassian time and URL for a repeated date-only card', async () => {
    vi.useFakeTimers().setSystemTime(new Date('2026-12-16'));
    const text = (value: string) => ({ value });
    const icon = (name: string, value: string) => ({ type: 'textWithIcon', parameters: { icon: text(name), text: text(value) } });
    const make = (city: string, path: string) => ({ type: 'blockContainer', slots: { component: [
      { type: 'contentBlock', parameters: { title: text('Team for Builders: ' + city) } },
      { type: 'blockContainer', slots: { component: [icon('CalendarIcon', '25-27 February 2027'), icon('LocationIcon', city)] } },
      { type: 'link', parameters: { text: text('Register today'), href: text('https://events.atlassian.com/' + path) } },
    ] } });
    const card = make('Bengaluru', 'teamforbuilders-bengaluru?utm_source=test');
    const payload = JSON.stringify({ cards: [card, make('Berlin', 'teamforbuilders-berlin'), card] });
    const result = await page('Atlassian', '<script>\nwindow._uniformPreloadedComposition=' + payload + '\n</script>');
    expect(result.errors).toEqual([]);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toMatchObject({
      sourceUrl: 'https://events.atlassian.com/teamforbuilders-bengaluru/home',
      startDateTime: new Date('2027-02-25T08:00:00+05:30'),
    });
  });

  it('reads only upcoming local project JSON and retains good projects if a second read fails', async () => {
    const card = (path: string) => '<a class="card--upcoming" href="' + path + '">' +
      '<div class="card__body"><div aria-label="15 Jan 2030, Bangalore"></div></div></a>';
    vi.mocked(fetchJson).mockResolvedValueOnce({ project: { title: 'Cloud', start_at: '2030-01-15T08:30:00Z',
      location: 'Bengaluru', absolute_url: 'https://hasgeek.com/demo/cloud/' } }).mockRejectedValueOnce(new Error('HTTP 500'));
    const result = await page('Hasgeek', card('/demo/cloud/') + card('/demo/talk/') + card('//example.org/'));
    expect(result.events.map(row => row.title)).toEqual(['Cloud']);
    expect(result.errors).toHaveLength(1);
    expect(fetchJson).toHaveBeenCalledTimes(2);
  });

  it('ignores the chapter archive and rejects a broken upcoming section', async () => {
    const start = '<div id="chapter-upcoming-events">';
    const old = start + 'No upcoming event for this chapter.</div>' + start + 'Archive</div>';
    expect(await page('null Bangalore', old)).toMatchObject({ events: [], errors: [] });
    expect((await page('null Bangalore', '<main>No upcoming event for this chapter.</main>')).errors).toHaveLength(1);
  });
});
