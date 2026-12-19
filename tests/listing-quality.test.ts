import { describe, expect, it } from 'vitest';
import { conferenceEnd, readReviewedEvents } from '@/lib/scrapers/adapters/reviewed-events';
import { NON_BENGALURU_CITY_VALUE, offCityReason } from '@/lib/scrapers/core/geo';
import { compareSource } from '@/lib/scrapers/core/published-time';
import { readTicketStatus, reviewedNotice, ticketChange, ticketPage } from '@/lib/scrapers/core/ticket-status';
import sift from 'sift';
import { buildEventFilter } from '@/lib/events/query';
import { endTimeKnown } from '@/lib/events/time-known';

const row = {
  sourceUrl: 'https://luma.com/sample', source: 'luma', title: 'Bengaluru Meetup',
  startDateTime: new Date('2027-01-07T18:00:00+05:30'),
};
function page(url: string, ...states: string[]) {
  return '<script type="application/ld+json">' + JSON.stringify({
    '@type': 'Event', name: row.title, url, startDate: row.startDateTime.toISOString(),
    endDate: '2027-01-07T20:00:00+05:30',
    offers: states.map(availability => ({ availability: 'https://schema.org/' + availability })),
  }) + '</script>';
}

describe('public ticket refresh', () => {
  it('distinguishes a full waitlist from a closed event and ignores incidental text', () => {
    const full = page(row.sourceUrl, 'SoldOut');
    const notice = '<h2>Registration</h2><div>Event Full</div><button>Join Waitlist</button>';
    expect(readTicketStatus(row, full + notice, row.sourceUrl)).toBe('waitlist');
    expect(readTicketStatus(row, full + 'Registration Registration Closed', row.sourceUrl)).toBe('closed');
    expect(readTicketStatus(row, full + '<script>' + notice + '</script>', row.sourceUrl)).toBe('soldOut');
    expect(readTicketStatus(row, page(row.sourceUrl, 'SoldOut', 'InStock') + notice, row.sourceUrl)).toBe('open');
  });

  it('requires a supported detail URL, matching occurrence and authoritative inventory', () => {
    const url = 'https://luma.com/new-slug';
    const html = page(url, 'InStock');
    expect(readTicketStatus(row, html, url)).toBe('open');
    expect(readTicketStatus(row, html, row.sourceUrl)).toBeUndefined();
    expect(readTicketStatus({ ...row, title: 'Other' }, html, url)).toBeUndefined();
    expect(readTicketStatus({ ...row, startDateTime: new Date(0) }, html, url)).toBeUndefined();
    expect(readTicketStatus(row, 'Registration closed', row.sourceUrl)).toBeUndefined();
    expect(ticketPage(url + '?invite=sample')).toBe(url);
    expect(ticketPage('https://luma.com.example.org/sample')).toBeUndefined();
    expect(ticketPage('https://luma.com/checkout/sample')).toBeUndefined();
    expect(ticketChange({ ...row, soldOut: true }, undefined)).toBeUndefined();
  });

  it('only accepts a chapter registration banner for the exact published local start', () => {
    const sourceUrl = 'https://globalai.community/e/abc';
    const event = { ...row, sourceUrl, source: 'company' };
    const html = row.title + ' Registration closed About this event Thursday, 7 January 2027 18:00 - 20:00';
    expect(readTicketStatus(event, html, sourceUrl)).toBe('closed');
    expect(readTicketStatus(event, html.replace('18:00', '18:30'), sourceUrl)).toBeUndefined();
  });

  it('keeps sales notices scoped to one ticket ID and date, and live reopenings win', () => {
    const sourceUrl = 'https://www.eventbrite.com/e/sample-tickets-1330268963279';
    const title = 'Women in Tech Bengaluru - OutGeekWomen';
    const ticket = { ...row, title, sourceUrl, source: 'eventbrite', startDateTime: new Date('2027-06-03T12:30Z') };
    expect(reviewedNotice(ticket)).toBe('closed');
    const alternate = { ...ticket, title: 'Women in Tech Bengaluru · OutGeek Women in Tech' };
    expect(reviewedNotice(alternate)).toBe('closed');
    expect(reviewedNotice({ ...alternate, sourceUrl: sourceUrl + '0' })).toBeUndefined();
    expect(reviewedNotice({ ...alternate, title: 'Different event' })).toBeUndefined();
    expect(reviewedNotice({ ...alternate, startDateTime: row.startDateTime })).toBeUndefined();
    expect(reviewedNotice({ ...alternate, registrationCheckedAt: new Date() })).toBeUndefined();
    const live = page(sourceUrl, 'InStock').replace(row.title, title)
      .replace(row.startDateTime.toISOString(), ticket.startDateTime.toISOString());
    expect(readTicketStatus(alternate, live, sourceUrl)).toBe('open');
    expect(readTicketStatus(alternate, live.replace('InStock', 'SoldOut') + 'Sales ended Share this event', sourceUrl)).toBe('closed');
    expect(reviewedNotice({ ...ticket, startDateTime: row.startDateTime })).toBeUndefined();
    expect(reviewedNotice({ ...ticket, registrationCheckedAt: new Date() })).toBeUndefined();
    expect(ticketChange({ ...ticket, soldOut: true, registrationState: 'closed' }, 'open'))
      .toEqual({ soldOut: false, registrationState: undefined });
    const listing = { ...row, sourceUrl, source: 'eventbrite' };
    const html = page(sourceUrl, 'SoldOut') + 'Sales ended Share this event';
    expect(readTicketStatus(listing, html, sourceUrl)).toBe('closed');
    expect(readTicketStatus(listing, html, sourceUrl + '1')).toBeUndefined();
  });
});

describe('conference duration and location', () => {
  it('includes day five in browsing and chat while retaining the shorter notification window', () => {
    const now = new Date('2027-01-06T09:00Z');
    const event = { startDateTime: new Date('2027-01-02T09:00Z'), endDateTime: new Date('2027-01-06T14:00Z') };
    const matches = (spanning: boolean) => sift(buildEventFilter({ includeOngoing: true, spanning }, null, now) as unknown as Parameters<typeof sift>[0])(event);
    expect(matches(true)).toBe(true);
    expect(matches(false)).toBe(false);
  });

  it('keeps all days including the last evening without fabricating an end clock', () => {
    const edition = { id: 'demo', title: 'Conference', organizer: 'Host', description: 'Technical conference',
      publicEventUrl: 'https://example.org/demo', date: '2027-01-20', endDate: '2027-01-22', city: 'Bengaluru' };
    for (const input of [edition, { ...edition, startTime: '09:00' }]) {
      const event = readReviewedEvents([input], new Date('2027-01-22T18:29:00Z')).events[0];
      expect(event.endDateTime?.toISOString()).toBe('2027-01-22T18:29:59.999Z');
      expect(endTimeKnown(event.endDateTime!)).toBe(false);
      expect(readReviewedEvents([input], new Date('2027-01-22T18:30:00Z')).events).toEqual([]);
    }
    expect(endTimeKnown('2027-01-22T18:29:00Z')).toBe(true);
  });
  it('restricts edition repairs to confirmed dates and preserves precise final-day times', () => {
    const event = { ...row, sourceUrl: 'https://events.linuxfoundation.org/open-nexus-india/',
      startDateTime: new Date('2027-09-09T00:00Z') };
    expect(conferenceEnd(event)?.toISOString()).toBe('2027-09-10T18:29:59.999Z');
    expect(conferenceEnd({ ...event, startDateTime: new Date('2028-09-09T00:00Z') })).toBeUndefined();
    expect(conferenceEnd({ ...event, endDateTime: new Date('2027-09-10T11:00Z') })).toBeUndefined();
  });
  it('recognizes distinct Meetup occurrence codes without merging their dates', () => {
    const url = 'https://www.meetup.com/community/events/abc123456789/';
    const listing = { ...row, source: 'meetup', sourceUrl: url, dateOnlyStart: true };
    expect(compareSource(listing, page(url), url).status).toBe('preciseTime');
    expect(compareSource(listing, page(url), url.replace('abc', 'def')).status).toBe('ambiguous');
  });
  it('excludes other campuses on ingest and on read, but keeps the Tumkur Road corridor', () => {
    for (const city of ['Tumkur', 'Tumakuru', 'Karur', 'Karudayampalayam']) {
      expect(NON_BENGALURU_CITY_VALUE.test(city)).toBe(true);
      expect(offCityReason({ city, title: 'Cloud workshop' })?.field).toBe('city');
    }
    expect(offCityReason({ title: 'Conference', venue: 'BIEC, Tumkur Road' })).toBeUndefined();
    expect(NON_BENGALURU_CITY_VALUE.test('Tumkur Road, Bengaluru')).toBe(false);
  });
});
