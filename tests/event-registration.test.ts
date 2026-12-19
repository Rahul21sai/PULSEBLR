import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import EventActions from '@/app/events/[id]/EventDetailClient';
import type { EventDetail } from '@/lib/events/serialize';
import { registrationStatus, registrationDeadlineDate } from '@/lib/events/registration';
import { eventNodeToRawEvent } from '@/lib/scrapers/core/jsonld';
import { rawEventsFromIcs } from '@/lib/scrapers/core/ics';
import { isNearTwin, pickNearTwin, preciseTimingUpgrade } from '@/lib/scrapers/core/event-match';
import { startTimeKnown } from '@/lib/events/time-known';
import { buildEventJsonLd } from '@/lib/events/seo';

const now = new Date('2026-11-28T18:29:59.999Z');
const sourceUrl = 'https://example.org/events/bengaluru';
const options = { source: 'allevents', baseUrl: sourceUrl };
const node = { name: 'Bengaluru Design Meetup', startDate: '2026-11-28', url: sourceUrl };

describe('Bengaluru registration deadlines', () => {
  it('keeps the last millisecond open and closes one millisecond later', () => {
    for (const registrationDeadline of [now, now.toISOString(), '2026-11-28', '2026-11-28T23:59:59.999+05:30']) {
      expect(registrationStatus({ registrationDeadline }, now)).toBeNull();
      expect(registrationStatus({ registrationDeadline }, new Date(+now + 1))).toBe('Registration closed');
    }
  });

  it('interprets local clocks in IST, ignores invalid deadlines and gives sold out precedence', () => {
    expect(registrationDeadlineDate('2026-11-28 19:00:00')?.toISOString()).toBe('2026-11-28T13:30:00.000Z');
    expect(registrationStatus({ registrationDeadline: '2026-02-30' }, now)).toBeNull();
    expect(registrationStatus({}, now)).toBeNull();
    expect(registrationStatus({ soldOut: true, registrationDeadline: new Date(0) }, now)).toBe('Sold out');
  });

  it('keeps a mixed-price event open if it still has a tier with tickets', () => {
    const closed = { availability: 'https://schema.org/SoldOut', url: sourceUrl + '/old' };
    const open = { availability: 'https://schema.org/InStock', url: sourceUrl + '/register' };
    const event = eventNodeToRawEvent({ ...node, offers: [closed, open] }, options)!;
    expect(event.soldOut).toBe(false);
    expect(event.applyLink).toBe(open.url);
    expect(eventNodeToRawEvent({ ...node, offers: [closed] }, options)?.soldOut).toBe(true);
    expect(eventNodeToRawEvent({ ...node, offers: [closed, {}] }, options)?.soldOut).toBeUndefined();
  });
});

describe('source-confirmed date-only events', () => {
  const listing = eventNodeToRawEvent(node, options)!;
  const timed = eventNodeToRawEvent({ ...node, startDate: '2026-11-28T19:00:00+05:30' }, options)!;

  it('preserves stored occurrence keys and distinguishes a published 19:00 from an unknown start', () => {
    expect(listing.startDateTime).toEqual(timed.startDateTime);
    expect(startTimeKnown(listing)).toBe(false);
    expect(startTimeKnown(timed)).toBe(true);
    expect(startTimeKnown({ ...timed, dateOnlyStart: undefined })).toBe(true);
    expect(preciseTimingUpgrade(listing, timed)).toMatchObject({ startDateTime: timed.startDateTime });
    expect(preciseTimingUpgrade(timed, listing)).toBeNull();
  });

  it('does not use the storage clock to choose between multiple same-day performances', () => {
    const later = { ...timed, startDateTime: new Date(+timed.startDateTime + 3600_000) };
    expect(pickNearTwin(listing, [timed, later])).toBeUndefined();
    expect(pickNearTwin(listing, [later])).toBe(later);
    expect(isNearTwin(listing, { ...timed, startDateTime: new Date(+timed.startDateTime + 86400_000) })).toBe(false);
  });

  it('converts an exclusive all-day ICS end to the final inclusive IST day', () => {
    const [event] = rawEventsFromIcs([
      'BEGIN:VEVENT', 'SUMMARY:Conference', 'DTSTART;VALUE=DATE:20261128',
      'DTEND;VALUE=DATE:20261129', 'END:VEVENT',
    ].join('\r\n'), { source: 'meetup', fallbackUrl: sourceUrl });
    expect(startTimeKnown(event)).toBe(false);
    expect(event.endDateTime?.toISOString()).toBe('2026-11-28T18:29:59.999Z');
  });

  it('publishes only the known calendar day and omits in-stock claims after registration closes', () => {
    const ld = buildEventJsonLd({
      _id: 'demo', title: listing.title, startDateTime: listing.startDateTime.toISOString(),
      dateOnlyStart: true, format: 'offline', isFree: true, registrationDeadline: '2000-11-28',
    }, sourceUrl)!;
    expect(ld.startDate).toBe('2026-11-28');
    expect(ld.offers).not.toHaveProperty('availability');
    expect(ld.offers).toMatchObject({ availabilityEnds: '2000-11-28T18:29:59.999Z' });
  });
});

const session = vi.hoisted(() => ({ status: 'authenticated' }));
vi.mock('next-auth/react', () => ({ useSession: () => session }));
vi.mock('@/app/components/SaveButton', () => ({ default: () => 'Save' }));

describe.each(['rail', 'bar'] as const)('%s registration control', variant => {
  const event: EventDetail = {
    _id: 'example', sourceUrl, source: 'meetup', applyLink: sourceUrl + '/ticket',
    title: node.name, startDateTime: now.toISOString(), format: 'offline', hasFood: 'unknown',
    isFree: true, category: [],
  };
  it('preserves the open registration deep link', () => {
    const html = renderToStaticMarkup(createElement(EventActions, { event, variant, status: null }));
    expect(html).toContain('>Register<');
    expect(html).toContain('href="' + event.applyLink + '"');
  });

  it('returns to the same event after an expired session without exposing outbound links', () => {
    session.status = 'unauthenticated';
    try {
      const html = renderToStaticMarkup(createElement(EventActions, { event, variant, status: null }));
      expect(html).toContain('href="/login?callbackUrl=%2Fevents%2Fexample"');
      expect(html).not.toContain(sourceUrl);
      expect(html).not.toContain('/ics');
    } finally {
      session.status = 'authenticated';
    }
  });

  it('links a full event to its host waitlist without advertising open tickets', () => {
    const status = registrationStatus({ soldOut: true, registrationState: 'waitlist' });
    const html = renderToStaticMarkup(createElement(EventActions, { event, variant, status }));
    expect(html).toContain('Join waitlist');
    expect(html).toContain('href="' + sourceUrl + '"');
    expect(html).not.toContain(event.applyLink);
    expect(html).not.toContain('>Register<');
    expect(registrationStatus({ soldOut: true, registrationState: 'closed' })).toBe('Registration closed');
  });

  it.each(['Sold out', 'Registration closed'] as const)('shows %s, source and save', status => {
    const html = renderToStaticMarkup(createElement(EventActions, { event, variant, status }));
    expect(html).toContain(status);
    expect(html).toContain('View source');
    expect(html).toContain('href="' + sourceUrl + '"');
    expect(html).not.toContain(event.applyLink);
    expect(html).toContain('Save');
  });
});
