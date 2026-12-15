import { afterEach, describe, expect, it, vi } from 'vitest';
import { safeFetch } from '@/lib/security/safe-fetch';
import { COMMUNITY_CALENDARS } from '@/lib/scrapers/community-calendars';
import { scrapeCommunity } from '@/lib/scrapers/adapters/communities';
import { bevyCandidate, scrapeBevy } from '@/lib/scrapers/adapters/bevy';
import { fetchJson } from '@/lib/scrapers/core/http';
import { isNearTwin, rawOccurrenceKey } from '@/lib/scrapers/core/event-match';
import { acceptsMeetupOccurrence } from '@/lib/scrapers/adapters/meetup';
import { linksToUnavailable } from '@/lib/scrapers/core/public-edition';
import { ingestEvents, updateSource } from '@/lib/scrapers/ingestion';
import { normalizeEvent } from '@/lib/scrapers/normalizer';
import Event from '@/lib/models/Event';
import Source from '@/lib/models/Source';
import type { TaggingInput } from '@/lib/llm/tagger';

vi.mock('@/lib/security/safe-fetch', () => ({ safeFetch: vi.fn() }));
vi.mock('@/lib/scrapers/core/http', async original => ({
  ...await original<typeof import('@/lib/scrapers/core/http')>(), fetchJson: vi.fn(),
}));
vi.mock('@/lib/mongodb', () => ({ default: async () => undefined }));
vi.mock('@/lib/llm/tagger', async original => {
  const tagger = await original<typeof import('@/lib/llm/tagger')>();
  return { ...tagger, tagEventsWithReport: (inputs: TaggingInput[]) => tagger.tagEventsWithReport(inputs, { skipLlm: true }) };
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.resetAllMocks();
  vi.useRealTimers();
});

const now = new Date('2026-12-14T10:00:00+05:30');
const gdg = COMMUNITY_CALENDARS.find(row => row.label === 'GDG Cloud Bengaluru')!;
const azure = COMMUNITY_CALENDARS.find(row => row.kind === 'azure')!;
const paytm = COMMUNITY_CALENDARS.find(row => row.kind === 'luma-host')!;
const cnc = COMMUNITY_CALENDARS.find(row => row.kind === 'ocg')!;
const url = 'https://gdg.community.dev/events/details/google-gdg-cloud-bengaluru-presents-cloud-day/';
const node = {
  '@type': 'Event', name: 'Cloud engineering day', startDate: '2026-12-19T10:30:00+05:30',
  location: { name: 'Google Ananta', address: { addressLocality: 'Bengaluru' } },
};
const data = { url, id: 55, audience_type: 'IN_PERSON', status: 'Published', virtual_event_type: 'internal' };
const next = (pageProps: object) => '<script id="__NEXT_DATA__" type="application/json">' +
  JSON.stringify({ props: { pageProps } }) + '</script>';
const json = (fields: object) => '<script type="application/ld+json">' + JSON.stringify(fields) + '</script>';
const list = (links: string[]) => next({
  chapterSlug: 'gdg-cloud-bengaluru', prerenderData: {
    upcomingEvents: { results: links.map(url => ({ url })) },
    pastEvents: { results: [{ url: url + 'past/' }] },
  },
});

function pages(fixtures: Record<string, string>) {
  vi.mocked(safeFetch).mockImplementation(async request => {
    if (!fixtures[request]) throw new Error('Unknown fixture');
    return { body: fixtures[request], finalUrl: request, status: 200, truncated: false, contentType: 'text/html' };
  });
}

describe('verified community calendars', () => {
  it('reserves each approved edition once across co-hosts and ignores provider flags for in-person events', async () => {
    const seen = new Set<string>();
    pages({
      [gdg.url]: list([url, url + '?utm_source=calendar']),
      [url]: next({ eventData: data }) + json({ ...node, offers: { url: 'https://example.org/tickets/private' } }),
    });
    const result = await scrapeCommunity(gdg, now, seen);
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toMatchObject({
      source: 'bevy', sourceEventId: 'bevy-55', sourceUrl: url, applyLink: url,
      rawFormat: 'offline', venue: 'Google Ananta', isFree: null,
      startDateTime: new Date('2026-12-19T05:00:00Z'),
    });
    expect((await scrapeCommunity(gdg, now, seen)).events).toHaveLength(0);
    expect(vi.mocked(safeFetch).mock.calls.map(call => call[0])).toEqual([gdg.url, url, gdg.url]);
    const hit = { ...data, audience_type: 'In-person', venue_city: 'Bangalore', start_date_iso: node.startDate };
    expect(bevyCandidate(hit, gdg.url, now)).toBe(url);
    expect(bevyCandidate({ ...hit, venue_city: 'Noida' }, gdg.url, now)).toBeUndefined();
    expect(bevyCandidate({ ...hit, chapter_is_private: true }, gdg.url, now)).toBeUndefined();
  });

  it('follows only approved paths, skips disabled editions and surfaces broken calendars separately from quiet ones', async () => {
    pages({ [gdg.url]: list(['https://example.org/events/details/other/', url + '?token=secret', url]) });
    const row = await scrapeCommunity(gdg, now, new Set(), link => link !== url);
    expect(row.errors).toHaveLength(1);
    expect(vi.mocked(safeFetch)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(safeFetch).mock.calls[0][1]?.allowRedirect?.(new URL('http://localhost/'))).toBe(false);
    pages({ [gdg.url]: list([]) });
    expect((await scrapeCommunity(gdg, now)).errors).toEqual([]);
    pages({ [gdg.url]: '<p>Try again later</p>' });
    expect((await scrapeCommunity(gdg, now)).errors).toHaveLength(1);
  });

  it.each([
    { eventStatus: 'https://schema.org/EventCancelled' },
    { eventStatus: { '@id': 'https://schema.org/EventCancelled' } },
    { eventStatus: { '@id': 'https://schema.org/EventPostponed' } },
    { offers: { availability: 'https://schema.org/SoldOut' } },
    { offers: { availability: 'https://schema.org/OutOfStock' } },
    { offers: { availability: { '@id': 'https://schema.org/OutOfStock' } } },
    { offers: { validThrough: '2026-12-10T12:00:00Z' } },
    { name: 'Placeholder (agenda under discussion)' },
    { description: 'Invite-only meeting' },
    { eventAttendanceMode: 'https://schema.org/OnlineEventAttendanceMode' },
    { startDate: '2025-12-15T08:00:00Z' },
    { location: { name: 'Microsoft Office', address: { addressLocality: 'Noida' } } },
    { location: { name: 'Bengaluru, India' } },
  ])('holds or skips unsupported editions %j', async change => {
    pages({ [gdg.url]: list([url]), [url]: json({ ...node, ...change }) + next({ eventData: data }) });
    expect((await scrapeCommunity(gdg, now)).events).toHaveLength(0);
  });

  it('keeps unpublished editions out of the review list and suppresses cancelled reposts', async () => {
    const hidden = url.replace('cloud-day', 'hidden');
    const cancelled = url.replace('cloud-day', 'cancelled');
    pages({
      [gdg.url]: list([hidden, cancelled]),
      [hidden]: next({ eventData: { ...data, url: hidden, is_hidden: true } }) + json(node) + json(node),
      [cancelled]: next({ eventData: { ...data, url: cancelled, status: 'Cancelled' } }) + json(node),
    });
    const unavailable = new Set<string>();
    const result = await scrapeCommunity(gdg, now, new Set(), () => true, unavailable);
    expect(result).toMatchObject({ events: [], review: [], errors: [] });
    expect(unavailable.has(cancelled.slice(0, -1))).toBe(true);
  });

  it('prices an open ticket tier independently of expired and sold-out offers', async () => {
    pages({
      [gdg.url]: list([url]),
      [url]: next({ eventData: data }) + json({ ...node, offers: [
        { price: 0, validThrough: '2026-12-10T12:00:00Z' },
        { price: 250, availability: 'https://schema.org/SoldOut' },
        { price: 500, availability: 'https://schema.org/InStock' },
      ] }),
    });
    const result = await scrapeCommunity(gdg, now);
    expect(result.events[0]).toMatchObject({ isFree: false, price: 500, soldOut: false });
    expect(result.events[0].priceMax).toBeUndefined();
  });

  it('keeps Bevy search and direct edition review consistent across URL spelling variants', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    const ambiguous = url.replace('cloud-day', 'other');
    const disabled = url.replace('cloud-day', 'disabled');
    const hit = { venue_city: 'Bengaluru', start_date_iso: node.startDate };
    vi.mocked(fetchJson).mockImplementation(async request =>
      request.startsWith('https://gdg.community.dev/') && request.endsWith('page=1')
        ? { results: [url, url.slice(0, -1), ambiguous, disabled].map(link => ({ ...hit, url: link })) }
        : { results: [] });
    pages({
      [url]: next({ eventData: data }) + json(node),
      [ambiguous]: next({ eventData: { ...data, url: ambiguous, id: 56 } }) +
        json({ ...node, startDate: [node.startDate, '2026-12-20T08:00:00Z'] }),
    });
    const seen = new Set<string>();
    const result = await scrapeBevy(link => link !== disabled.slice(0, -1), seen);
    expect(result.events).toHaveLength(1);
    expect(result.review).toEqual([expect.stringContaining(ambiguous)]);
    expect(result.errors).toEqual([]);
    expect([...seen].sort()).toEqual([url.slice(0, -1), ambiguous.slice(0, -1)].sort());
    expect(safeFetch).toHaveBeenCalledTimes(2);
  });

  it('checks capacity and uses the local venue for a hybrid even when a virtual link comes first', async () => {
    const mixed = json({ ...node, eventAttendanceMode: 'MixedEventAttendanceMode',
      location: [{ '@type': 'VirtualLocation', url: 'https://example.org/join/secret' }, node.location] });
    const hybrid = { ...data, audience_type: 'HYBRID', total_capacity: 180 };
    pages({ [gdg.url]: list([url]), [url]: mixed + next({ eventData: { ...hybrid, total_attendees: 180 } }) });
    expect((await scrapeCommunity(gdg, now)).events).toHaveLength(0);
    pages({ [gdg.url]: list([url]), [url]: mixed + next({ eventData: { ...hybrid, total_attendees: 170 } }) });
    const result = await scrapeCommunity(gdg, now);
    expect(result.events[0]).toMatchObject({ venue: 'Google Ananta', rawFormat: 'hybrid', capacity: 180,
      attendeeCount: 170, onlineLink: undefined });
    expect(JSON.stringify(result)).not.toContain('secret');
  });

  it('validates Azure stops independently and holds multi-city dates instead of taking the first venue', async () => {
    const local = 'https://techskilll.com/event/devday';
    const tour = 'https://techskilll.com/hackathon/series';
    const remote = 'https://techskilll.com/event/noida';
    const noida = { name: 'Microsoft Office, Noida', address: 'Noida' };
    pages({
      [azure.url]: '<section><h2>Upcoming events</h2>' + [local, tour, remote].map(link =>
        '<a href="' + link + '">Details</a>').join('') + '</section><section><h2>Past events</h2>' +
        '<a href="https://techskilll.com/event/past">Past</a></section>',
      [local]: json({ ...node, url: local, '@id': 'https://example.org/?token=secret',
        eventAttendanceMode: 'MixedEventAttendanceMode', offers: { price: 0 } }),
      [tour]: json({ ...node, url: tour, location: [node.location, noida] }),
      [remote]: json({ ...node, url: remote, location: noida }),
    });
    const batch = await scrapeCommunity(azure, now);
    expect(batch.events).toHaveLength(1);
    expect(batch.events[0]).toMatchObject({ sourceUrl: local, rawFormat: 'hybrid', isFree: true });
    expect(JSON.stringify(batch)).not.toContain('secret');
    expect(batch.review).toEqual([expect.stringContaining(tour)]);
    expect(batch.errors).toEqual([]);
  });

  it('uses Paytm’s public host feed and verifies the co-host on the edition itself', async () => {
    const feed = 'https://api.lu.ma/user/profile/events-hosting?user_api_id=usr-example&pagination_limit=50&period=future';
    const event = { visibility: 'public', location_type: 'offline', url: 'meetup-blr', api_id: 'evt-test',
      geo_address_info: { city: 'Bengaluru' } };
    const entries = [event, { ...event, url: 'hidden', visibility: 'private' },
      { ...event, url: 'other', geo_address_info: { city: 'Delhi' } },
      { ...event, url: 'unrelated' }].map(evt => ({ event: evt, registration_availability: 'open' }));
    const details = (username: string) => json(node) + next({ initialData: {
      data: { event, registration_availability: 'open', hosts: [{ username }] },
    } });
    pages({
      [paytm.url]: next({ initialData: { user: { username: 'paytm', api_id: 'usr-example' } } }),
      [feed]: JSON.stringify({ entries }), 'https://luma.com/meetup-blr': details('paytm'),
      'https://luma.com/unrelated': details('another'),
    });
    const batch = await scrapeCommunity(paytm, now);
    expect(batch.errors).toEqual([]);
    expect(batch.events).toHaveLength(1);
    expect(batch.events[0]).toMatchObject({ source: 'luma', sourceEventId: 'evt-test', organizer: 'Paytm Community' });
    expect(vi.mocked(safeFetch)).toHaveBeenCalledTimes(4);
  });

  it('reads Open Community Groups iCalendar only for an available, current event and respects IST', async () => {
    const event = cnc.url + '/event/evt123';
    const block = (heading: string, link: string) =>
      '<div><h2>' + heading + '</h2><div><a href="' + link + '">Details</a></div></div>';
    const html = block('Next event', event) + block('Past Events', cnc.url + '/event/old');
    pages({
      [cnc.url]: html, [event]: '<h1>In-person event</h1>',
      [event + '/calendar.ics']: ['BEGIN:VEVENT','UID:events@example.org','SUMMARY:Kubernetes Bangalore',
        'DTSTART;TZID=Asia/Calcutta:20261219T103000','LOCATION:Red Hat\\, Bengaluru',
        'URL:' + event,'STATUS:CONFIRMED','END:VEVENT'].join('\r\n'),
    });
    const batch = await scrapeCommunity(cnc, now);
    expect(batch.events[0]).toMatchObject({ venue: 'Red Hat, Bengaluru', startDateTime: new Date('2026-12-19T05:00:00Z') });
    expect(JSON.stringify(batch)).not.toContain('events@example.org');
    expect(batch.errors).toEqual([]);
    pages({ [cnc.url]: html, [event]: '<p>In-person event · Sold out</p>' });
    const unavailable = new Set<string>();
    expect((await scrapeCommunity(cnc, now, new Set(), () => true, unavailable)).events).toEqual([]);
    const repost = { ...batch.events[0], sourceUrl: 'https://www.meetup.com/other/events/123/',
      applyLink: undefined, description: '**RSVP here:** ' + event + '?utm_source=repost' };
    expect(linksToUnavailable(repost, unavailable)).toBe(true);
    expect(linksToUnavailable({ ...repost, description: 'Past event: ' + event }, unavailable)).toBe(false);
    expect(linksToUnavailable({ ...repost, description: 'RSVP: ' + event + '-other' }, unavailable)).toBe(false);
    expect(linksToUnavailable({ ...repost, description: 'RSVP: ' + event + '?edition=other' }, unavailable)).toBe(false);
    expect(vi.mocked(safeFetch)).toHaveBeenCalledTimes(5);
  });

  it('checks the physical venue even when a multi-city Meetup listing says Bengaluru in its title', () => {
    const event = { title: 'Bengaluru developers', source: 'meetup', sourceUrl: url,
      description: 'Technical talks', startDateTime: now, rawFormat: 'hybrid', city: 'Bengaluru', venue: 'The Hub' };
    expect(acceptsMeetupOccurrence('staaake', event)).toBe(true);
    expect(acceptsMeetupOccurrence('staaake', { ...event, city: 'Delhi' })).toBe(false);
    expect(acceptsMeetupOccurrence('azure-sql-bangalore-user-group-meetup', { ...event, soldOut: true })).toBe(false);
  });

  it('matches a rescheduled Meetup across city and group calendars without merging recurrences', async () => {
    const page = 'https://www.meetup.com/bangalore-cyber-security-for-control-systems/events/317707150/';
    const uid = 'event_317707150@meetup.com';
    const city = {
      source: 'meetup', sourceUrl: page, sourceEventId: page, title: 'Cloud engineering',
      description: 'Technical workshop', startDateTime: new Date('2026-12-16T18:00Z'),
      endDateTime: new Date('2026-12-16T19:00Z'),
    };
    const calendar = { ...city, sourceEventId: uid, startDateTime: new Date('2026-12-17T18:00Z') };
    expect(rawOccurrenceKey(city)).toBe(rawOccurrenceKey(calendar));
    expect(isNearTwin(city, calendar)).toBe(true);
    expect(isNearTwin({ ...city, createdByUserId: 'owner' }, calendar)).toBe(false);
    for (const other of [
      { ...calendar, sourceEventId: uid + '#2026-12-17T18:00Z' },
      { ...calendar, sourceUrl: page.replace('317707150', '317707151'), sourceEventId: 'event_317707151@meetup.com' },
      { ...calendar, sourceUrl: page.replace('meetup.com', 'meetup.com.example.org') },
    ]) {
      expect(rawOccurrenceKey(city)).not.toBe(rawOccurrenceKey(other));
      expect(isNearTwin(city, other)).toBe(false);
    }

    const updated = await normalizeEvent(city);
    expect(updated.sourceEventId).toBe(uid);
    const stored = new Event({ ...updated, sourceEventId: page, startDateTime: calendar.startDateTime,
      endDateTime: new Date('2026-12-17T19:00Z'), dedupHash: 'old-hash' });
    const lookup = vi.spyOn(Event, 'findOne').mockResolvedValueOnce(null).mockResolvedValue(stored);
    vi.spyOn(stored, 'save').mockResolvedValue(stored);
    expect(await ingestEvents([updated])).toMatchObject({ updated: 1, inserted: 0 });
    expect(lookup.mock.calls[1][0]).toMatchObject({
      source: 'meetup', createdByUserId: { $exists: false }, supersededBy: null,
      $or: [{ visibility: 'public' }, { visibility: { $exists: false } }],
      $and: [{ $or: [{ sourceEventId: uid }, { sourceUrl: { $in: expect.arrayContaining([page]) },
        sourceEventId: { $in: expect.arrayContaining([page, null]) } }] }],
    });
    expect(lookup.mock.calls[1][0]).not.toHaveProperty('startDateTime');
    expect(stored).toMatchObject({ sourceEventId: uid, startDateTime: city.startDateTime,
      endDateTime: city.endDateTime, dedupHash: updated.dedupHash });
  });

  it('repairs a previously online Bevy row in place and scopes legacy IDs to the same public URL', async () => {
    const page = 'https://community.uipath.com/events/details/bangalore-workshop/';
    const updated = await normalizeEvent({
      title: 'Automation engineering', description: 'AI agent workshop', source: 'bevy',
      sourceEventId: 'bevy:community.uipath.com:55', sourceUrl: page,
      startDateTime: new Date(node.startDate), venue: 'UiPath Bengaluru', rawFormat: 'offline', isFree: null,
    });
    const old = new Event({ ...updated, sourceEventId: 'bevy-55', format: 'online', onlineLink: page,
      venue: undefined, dedupHash: 'old-hash' });
    const lookup = vi.spyOn(Event, 'findOne').mockResolvedValueOnce(null).mockResolvedValue(old);
    vi.spyOn(old, 'save').mockResolvedValue(old);
    expect((await ingestEvents([updated])).updated).toBe(1);
    expect(lookup.mock.calls[1][0]).toMatchObject({
      createdByUserId: { $exists: false },
      $and: [{ $or: [{ sourceEventId: updated.sourceEventId }, { sourceEventId: 'bevy-55', sourceUrl: page }] }],
    });
    expect(old).toMatchObject({ sourceEventId: updated.sourceEventId, format: 'offline', venue: 'UiPath Bengaluru',
      dedupHash: updated.dedupHash });
    expect(old.onlineLink).toBeUndefined();
  });

  it('tracks the same Meetup source after an admin renames it and clears resolved failures', async () => {
    const group = 'https://www.meetup.com/data-ai-forum/';
    const write = vi.spyOn(Source, 'findOneAndUpdate').mockResolvedValue(null);
    await updateSource('data ai forum', 'ical', group, { eventCount: 1 });
    expect(write.mock.calls[0][0]).toEqual({ kind: 'meetup-group', handle: 'data-ai-forum' });
    expect(write.mock.calls[0][1]).toMatchObject({ url: group, consecutiveEmptyScrapes: 0,
      $setOnInsert: { name: 'data ai forum' }, $unset: { lastError: 1, lastErrorAt: 1 } });
    expect(write.mock.calls[0][1]).not.toHaveProperty('name');
  });
});
