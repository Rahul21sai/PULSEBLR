import { describe, expect, it } from 'vitest';
import { isNearTwin, pickNearTwin, type MatchSighting } from '../lib/scrapers/core/event-match';
import { rawEventsFromHtml } from '../lib/scrapers/core/jsonld';
import { rawEventsFromIcs } from '../lib/scrapers/core/ics';

const startDateTime = new Date('2026-12-05T13:30:00Z');
const cedat: MatchSighting = {
  title: 'Founders & Investors Xplore by CEDAT', startDateTime, source: 'eventbrite', venue: 'Kaarya Shared Workspaces',
};
describe('scraped occurrence identity', () => {
  it('matches the live CEDAT pair and HTML-encoded titles', () => {
    expect(isNearTwin(cedat, { ...cedat, source: 'allevents', title: cedat.title.replace('&', '&amp;') })).toBe(true);
  });
  it('recognizes the Bengaluru in-person suffix used by the Bevy listing', () => {
    expect(isNearTwin(cedat, { ...cedat, title: cedat.title + ' [Bengaluru In- Person Meetup]' })).toBe(true);
  });
  it('keeps separate sessions and different venues on the same day', () => {
    expect(isNearTwin(cedat, { ...cedat, startDateTime: new Date(+startDateTime + 15 * 60_000) })).toBe(false);
    expect(isNearTwin(cedat, { ...cedat, venue: 'Palace Grounds' })).toBe(false);
  });
  it('refuses a date-only sighting when two performances on its day qualify', () => {
    const undatedTime = { ...cedat, source: 'devevents', startDateTime: new Date('2026-12-05T00:00:00Z') };
    const second = { ...cedat, startDateTime: new Date(+startDateTime + 15 * 60_000) };
    expect(pickNearTwin(undatedTime, [cedat, second])).toBeUndefined();
  });
  it('matches a renamed AllEvents listing by numeric ID and occurrence', () => {
    const first = { ...cedat, source: 'allevents', sourceUrl: 'https://allevents.in/bangalore/first/80002683979781' };
    const second = { ...first, title: 'Changed title', sourceUrl: 'https://allevents.in/bangalore/second/80002683979781?utm_campaign=city' };
    expect(isNearTwin(first, second)).toBe(true);
    expect(isNearTwin(first, { ...second, startDateTime: new Date(+startDateTime + 86400000) })).toBe(false);
    expect(isNearTwin(first, { ...second, createdByUserId: 'u' })).toBe(false);
  });
  it('keeps distinct native platform event IDs and technical titles separate', () => {
    expect(isNearTwin({ ...cedat, sourceEventId: 'one' }, { ...cedat, sourceEventId: 'two' })).toBe(false);
    expect(isNearTwin({ ...cedat, title: 'ಕನ್ನಡ Conference' }, { ...cedat, title: 'ಸಂಗೀತ Conference' })).toBe(false);
    expect(isNearTwin(cedat, { ...cedat, source: 'manual' })).toBe(false);
    expect(isNearTwin({ ...cedat, title: 'C++ Conference' }, { ...cedat, title: 'C# Conference' })).toBe(false);
  });
  it('keeps a multi-event JSON-LD listing page out of the source ID slot and skips postponed dates', () => {
    const event = { '@type': 'Event', name: 'One', startDate: startDateTime.toISOString(), url: 'https://example.org/agenda' };
    const nodes = [event, { ...event, name: 'Two' }, { ...event, name: 'Three', eventStatus: 'https://schema.org/EventPostponed' }];
    const events = rawEventsFromHtml('<script type="application/ld+json">' + JSON.stringify(nodes) + '</script>', { source: 'company', baseUrl: event.url });
    expect(events.map(e => e.title).sort()).toEqual(['One', 'Two']);
    expect(events.every(e => !e.sourceEventId)).toBe(true);
  });
  it('gives two instances of one iCalendar series their own stable IDs', () => {
    const ics = ['20261205', '20261212'].map(date => [
      'BEGIN:VEVENT', 'UID:one-series', 'SUMMARY:Code Club', 'RECURRENCE-ID:' + date + 'T130000Z',
      'DTSTART:' + date + 'T140000Z', 'END:VEVENT',
    ].join('\r\n')).join('\r\n');
    const events = rawEventsFromIcs(ics, { source: 'meetup', fallbackUrl: 'https://example.org/feed' });
    expect(new Set(events.map(e => e.sourceEventId)).size).toBe(2);
  });
});
