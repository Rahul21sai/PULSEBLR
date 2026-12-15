import { afterEach, describe, expect, it, vi } from 'vitest';
import { COMPANIES } from '@/lib/companies/registry';
import { scrapeDistrict } from '@/lib/scrapers/adapters/district';
import { scrapeEventbrite } from '@/lib/scrapers/adapters/eventbrite';
import {
  MEETUP_KEYWORDS,
  MeetupRequests,
  planMeetupKeywords,
  scrapeMeetupCity,
  scrapeMeetupGroup,
  scrapeMeetupGroupPage,
  scrapeMeetupGroupsSweep,
} from '@/lib/scrapers/adapters/meetup';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function serve(...replies: Array<string | number>) {
  const get = vi.fn(async () => {
    const reply = replies.shift();
    if (reply === undefined) throw new Error('Unexpected request');
    return typeof reply === 'number' ? new Response('', { status: reply }) : new Response(reply);
  });
  vi.stubGlobal('fetch', get);
  return get;
}

describe('Meetup request scheduling', () => {
  it('keeps daily terms while covering the long tail across successive IST dates', () => {
    const day = Date.parse('2026-12-14T18:30:00Z');
    const plans = Array.from({ length: 14 }, (_, i) => planMeetupKeywords(new Date(day + i * 86_400_000)));
    expect(planMeetupKeywords(new Date(day - 1))).not.toEqual(plans[0]);
    expect(planMeetupKeywords(new Date(day + 86_399_999))).toEqual(plans[0]);
    for (const plan of plans) {
      expect(plan).toEqual(expect.arrayContaining(['hardware', 'technology', 'hackathon', 'open source']));
      expect(plan.length).toBeLessThanOrEqual(43);
    }
    const topics = plans.slice(0, 5).flat();
    expect(topics).toEqual(expect.arrayContaining(MEETUP_KEYWORDS));
    const companies = COMPANIES.filter(row => row.strength === 'distinctive' && !row.rotate).map(row => row.name);
    expect(plans.flat()).toEqual(expect.arrayContaining(companies));
    expect(planMeetupKeywords(new Date(day), false).every(term => MEETUP_KEYWORDS.includes(term))).toBe(true);
  });

  it('keeps earlier results and tries only the first calendar if the 503 outage persists', async () => {
    vi.useFakeTimers();
    const event = {
      '@type': 'Event', name: 'Python meetup', startDate: '2026-12-19',
      url: 'https://www.meetup.com/bangpypers/events/317669016/',
    };
    const get = serve('<script type="application/ld+json">' + JSON.stringify(event) + '</script>', 503, 503, 503, 503);
    const requests = new MeetupRequests();
    const city = await scrapeMeetupCity(1, true, requests);
    expect(city.events.map(row => row.title)).toEqual([event.name]);
    expect(city.errors.at(-1)).toMatch(/503.*skipped/);
    const sweep = scrapeMeetupGroupsSweep(['one', 'two'], { requests });
    await vi.advanceTimersByTimeAsync(29_999);
    expect(get).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(1);
    expect((await sweep).outcomes.map(row => row.skipped)).toEqual([false, true]);
    expect(get).toHaveBeenCalledTimes(5);
    expect(requests.paused).toContain('503');
  });

  it('resumes after a valid first feed without fetching that calendar twice', async () => {
    vi.useFakeTimers();
    const calendar = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n';
    const get = serve(503, 503, 503, calendar, calendar);
    const requests = new MeetupRequests();
    await scrapeMeetupCity(1, true, requests);
    const pending = scrapeMeetupGroupsSweep(['one', 'two'], { requests });
    await vi.advanceTimersByTimeAsync(30_000);
    const sweep = await pending;
    expect(sweep.outcomes.map(row => [row.slug, row.skipped, row.errors])).toEqual([
      ['one', false, []], ['two', false, []],
    ]);
    expect(get).toHaveBeenCalledTimes(5);
    expect(get).toHaveBeenNthCalledWith(4, 'https://www.meetup.com/one/events/ical/', expect.anything());
    expect(get).toHaveBeenNthCalledWith(5, 'https://www.meetup.com/two/events/ical/', expect.anything());
    expect(requests.paused).toBeUndefined();
  });

  it.each([429, 503])('honors a rate limit or Retry-After on HTTP %i without a calendar check', async status => {
    const get = vi.fn(async () => new Response('', {
      status, headers: status === 503 ? { 'Retry-After': '120' } : undefined,
    }));
    vi.stubGlobal('fetch', get);
    const requests = new MeetupRequests();
    await scrapeMeetupCity(1, true, requests);
    const sweep = await scrapeMeetupGroupsSweep(['one', 'two'], { requests });
    expect(sweep.outcomes.every(row => row.skipped)).toBe(true);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('distinguishes invalid feeds from quiet ones, and resets the pause on a new run', async () => {
    const empty = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n';
    const get = serve('<html>Temporarily unavailable</html>', 404, 429, empty);
    const sweep = await scrapeMeetupGroupsSweep(['one', 'two', 'three', 'four'], { icsConcurrency: 1 });
    const [invalid, missing, limited, skipped] = sweep.outcomes;
    expect(invalid.errors[0]).toContain('invalid iCalendar');
    expect(missing.errors[0]).toContain('HTTP 404');
    expect(limited.errors[0]).toContain('HTTP 429');
    expect(limited.skipped).toBe(false);
    expect(skipped.skipped).toBe(true);
    expect(get).toHaveBeenCalledTimes(3);
    expect(await scrapeMeetupGroup('four')).toMatchObject({ events: [], errors: [] });
    expect(get).toHaveBeenCalledTimes(4);
  });

  it('never renders a refused group page', async () => {
    const render = vi.fn(async () => null);
    serve(403);
    const page = await scrapeMeetupGroupPage('example', { render });
    expect(page.error).toContain('HTTP 403');
    expect(render).not.toHaveBeenCalled();
  });

  it('rejects a cancelled local chapter edition even if its page suggests another event', async () => {
    const url = 'https://www.meetup.com/staaake/events/123456789/';
    const calendar = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'DTSTART:20261219T100000Z', 'SUMMARY:City meetup',
      'URL:' + url, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    const event = { '@type': 'Event', name: 'City meetup', startDate: '2026-12-19', url };
    const nodes = [
      { ...event, eventStatus: 'EventCancelled' },
      { ...event, url: url.replace('123456789', '987654321'), location: { name: 'The Hub, Bengaluru' } },
    ];
    serve(calendar, '<script type="application/ld+json">' + JSON.stringify(nodes) + '</script>');
    const unavailable = new Set<string>();
    expect((await scrapeMeetupGroup('staaake', unavailable)).events).toEqual([]);
    expect(unavailable.has(url.slice(0, -1))).toBe(true);
  });
});

describe('public listings', () => {
  it('flags unreadable city markup even when every request returned HTTP 200', async () => {
    vi.stubGlobal('fetch', async () => new Response('<html>Service unavailable</html>'));
    expect((await scrapeMeetupCity()).errors).toEqual([expect.stringContaining('No Meetup events')]);
    expect((await scrapeEventbrite()).errors).toEqual([expect.stringContaining('No Eventbrite listings')]);
  });

  it('stops walking Eventbrite categories on a refusal', async () => {
    const get = serve(405);
    expect((await scrapeEventbrite()).errors[0]).toContain('HTTP 405');
    expect(get).toHaveBeenCalledTimes(1);
  });

  it.each([403, 405, 429])('stops at a refused District index with HTTP %i', async status => {
    const get = serve(status);
    expect((await scrapeDistrict()).errors[0]).toContain('HTTP ' + status);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('only requests trusted, dated District listings once and reports detail refusals', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-14T00:00:00Z'));
    const child = 'https://cdn.district.in/sitemap/event-detail-pages.xml';
    const event = 'https://www.district.in/events/tedxgibs-bangalore-dec19-2026-buy-tickets';
    const sitemap = (...urls: string[]) => urls.map(url => '<loc>' + url + '</loc>').join('');
    const get = serve(
      sitemap(child.replace('cdn.district.in', 'outside.example'), child),
      sitemap(event.replace('district.in', 'outside.example'), event, event, event.replace('-dec19-2026', '')),
      403,
    );
    expect((await scrapeDistrict()).errors[0]).toContain('details HTTP 403');
    expect(get).toHaveBeenCalledTimes(3);
    expect(get).toHaveBeenNthCalledWith(2, child, expect.anything());
    expect(get).toHaveBeenNthCalledWith(3, event, expect.anything());
  });
});
