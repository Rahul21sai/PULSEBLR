import { afterEach, describe, expect, it, vi } from 'vitest';
import { EVENTBRITE_SOURCE_URL, scrapeEventbrite } from '../lib/scrapers/adapters/eventbrite';
import { fetchText, HttpError } from '../lib/scrapers/core/http';

vi.mock('../lib/scrapers/core/http', async importOriginal => ({
  ...await importOriginal<typeof import('../lib/scrapers/core/http')>(),
  fetchText: vi.fn(),
}));

const city = 'https://www.eventbrite.com/d/india--bangalore/events/';
const event = {
  '@type': 'Event', name: 'Cloud workshop', startDate: '2027-02-01',
  url: 'https://www.eventbrite.sg/e/cloud-workshop-tickets-123',
  location: { '@type': 'Place', name: 'Bengaluru', address: { addressLocality: 'Bengaluru' } },
};
const html = (...events: unknown[]) =>
  '<script type="application/ld+json">' + JSON.stringify({ '@graph': events }) + '</script>';
const next = '<link rel="next" href="?page=2">';
const get = vi.mocked(fetchText);

async function run() {
  vi.useFakeTimers();
  const result = scrapeEventbrite();
  await vi.runAllTimersAsync();
  return result;
}

afterEach(() => {
  get.mockReset();
  vi.useRealTimers();
});

describe('Eventbrite public directories', () => {
  it('uses independent organizer schedules on a directory outage without reopening ticket sales', async () => {
    const ticket = {
      ...event, name: 'Women in Tech Bengaluru · OutGeek Women in Tech', startDate: '2027-06-03T18:00:00+05:30', endDate: '2027-06-03T20:00:00+05:30',
      url: 'https://www.eventbrite.com/e/women-in-tech-bengaluru-outgeekwomen-tickets-1330268963279',
      offers: { availability: 'https://schema.org/InStock' },
    };
    get.mockRejectedValueOnce(new HttpError(405, city)).mockResolvedValueOnce(html(
      ticket, ticket,
      { ...ticket, url: 'https://www.eventbrite.com.evil.invalid/e/other-tickets-1' },
      { ...ticket, url: ticket.url + '1', offers: { availability: 'https://schema.org/SoldOut' } },
      { ...ticket, url: ticket.url + '2', location: { name: 'Chennai' } },
      { ...ticket, url: ticket.url + '3', offers: { url: 'https://example.com' } },
      { ...ticket, url: ticket.url + '4', startDate: '2027-06-03' },
      { ...ticket, url: ticket.url + '5', startDate: '2025-06-03T18:00:00+05:30' },
    ));
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-19'));
    const result = await scrapeEventbrite();
    expect(get.mock.calls.map(([url]) => url)).toEqual([city, 'https://outgeek.org/women-in-tech-bengaluru']);
    expect(result.errors).toEqual([expect.stringContaining('HTTP 405')]);
    expect(result.events).toHaveLength(1);
    expect(result.events[0].sourceUrl).toBe(ticket.url);
    expect(result.events[0].title).toBe('Women in Tech Bengaluru - OutGeekWomen');
    expect(result.events[0].soldOut).toBeUndefined();
  });

  it('keeps both failures visible if the independent calendar cannot be read', async () => {
    get.mockRejectedValueOnce(new HttpError(403, city)).mockRejectedValueOnce(new Error('offline'));
    const result = await run();
    expect(result.events).toEqual([]);
    expect(result.errors).toEqual([expect.stringContaining('HTTP 403'), 'OutGeek calendar failed']);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('uses the published city route and follows topic pagination even when the first page overlaps', async () => {
    get.mockResolvedValue(html())
      .mockResolvedValueOnce(html(event, event, { ...event, url: undefined }))
      .mockResolvedValueOnce(next + html(event))
      .mockResolvedValueOnce(html({ ...event, startDate: '2027-02-02' }));
    const result = await run();
    expect(EVENTBRITE_SOURCE_URL).toBe(city);
    expect(get.mock.calls.slice(0, 3).map(call => call[0])).toEqual([
      city,
      'https://www.eventbrite.com/d/india--bangalore/technology--events/',
      'https://www.eventbrite.com/d/india--bangalore/technology--events/?page=2',
    ]);
    expect(result.events.map(row => row.startDateTime.toISOString().slice(0, 10)))
      .toEqual(['2027-02-01', '2027-02-02']);
    expect(result.errors).toEqual([]);
  });

  it('stops a repeating feed, never follows an external pagination link, and rejects off-city events', async () => {
    get.mockResolvedValue(html()).mockResolvedValueOnce(
      '<link rel="next" href="https://example.org/">' + html(event, {
        ...event, url: 'https://www.eventbrite.com/e/other-tickets-124',
        location: { name: 'Chennai', address: { addressLocality: 'Chennai' } },
      })
    ).mockResolvedValueOnce(next + html(event));
    const result = await run();
    expect(result.events).toHaveLength(1);
    expect(result.events[0].sourceUrl).toBe(event.url);
    expect(get.mock.calls.every(([url]) => url.startsWith('https://www.eventbrite.com/d/india--bangalore/'))).toBe(true);
    expect(get.mock.calls.filter(([url]) => url.startsWith(city))).toHaveLength(2);
  });

  it.each([403, 405, 429])('retains previous pages and stops on HTTP %i', async status => {
    get.mockResolvedValueOnce(next + html(event)).mockRejectedValueOnce(new HttpError(status, city + '?page=2'));
    const result = await run();
    expect(get).toHaveBeenCalledTimes(2);
    expect(result.events).toHaveLength(1);
    expect(result.errors).toEqual([expect.stringContaining('HTTP ' + status)]);
  });
});
