import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  isDateOnlyStart,
  isNearTwin,
  matchTitle,
  pickNearTwin,
  preciseTimingUpgrade,
  type MatchSighting,
} from '@/lib/scrapers/core/event-match';
import { eventNodeToRawEvent } from '@/lib/scrapers/core/jsonld';

/*
 * The two live GIDS rows, field for field (scripts/diag-gids-dupe.ts, 2026-09-27). Most of this
 * file is the NEGATIVE half: a near-twin false positive does not mis-tag an event, it merges two
 * real events into one card, and the loser's own next sighting then merges into it forever.
 */
const GIDS_DEVEVENTS: MatchSighting = {
  title: 'Great International Developer Summit (GIDS)',
  startDateTime: new Date('2027-04-27T00:00:00.000Z'),
  source: 'devevents',
  city: 'Bengaluru',
};
const GIDS_COMPANY: MatchSighting = {
  title: 'Great International Developer Summit (GIDS) 2027',
  startDateTime: new Date('2027-04-26T10:00:00.000Z'),
  source: 'company',
  city: 'Bengaluru',
};

const at = (iso: string) => new Date(iso);
const s = (title: string, iso: string, source: string, city = 'Bengaluru'): MatchSighting => ({
  title,
  startDateTime: at(iso),
  source,
  city,
});

describe('isNearTwin — the pairs that ARE one event', () => {
  it('collapses the live GIDS pair (year suffix + date-only source one IST day off)', () => {
    expect(isNearTwin(GIDS_DEVEVENTS, GIDS_COMPANY)).toBe(true);
    expect(isNearTwin(GIDS_COMPANY, GIDS_DEVEVENTS)).toBe(true);
  });

  it('collapses a devevents record the dataset lists twice, with and without the year', () => {
    // flutterCon India / flutterCon India 2026, both 2026-11-21T00:00Z — measured in the dataset.
    expect(
      isNearTwin(
        s('flutterCon India', '2026-11-21T00:00:00.000Z', 'devevents'),
        s('flutterCon India 2026', '2026-11-21T00:00:00.000Z', 'devevents', 'Bangalore')
      )
    ).toBe(true);
  });

  it('collapses two precise sightings at the same start that differ only by the year', () => {
    expect(
      isNearTwin(
        s('Hacktoberfest 2026 Meetup', '2026-10-10T04:30:00Z', 'meetup'),
        s('Hacktoberfest', '2026-10-10T04:30:00Z', 'luma')
      )
    ).toBe(true);
  });
});

describe('published cross-posts', () => {
  const meetup: MatchSighting = {
    ...s('Why Learn Bitcoin in the Age of AI and Emerging Quantum Technologies?', '2026-12-19T09:30:00Z', 'meetup'),
    venue: 'Bitshala Bitspace',
  };
  const luma = {
    ...meetup, source: 'luma',
    venue: 'Bitshala Bitspace, 4th Floor, 365 Spaces, Mohan Edara Enclave, 455, 17th B Cross, Service Rd, Sector 6, HSR Layout, Bengaluru, Karnataka 560102, India',
  };

  it('matches a named venue with the full address in either ingestion order', () => {
    expect(pickNearTwin(meetup, [luma])).toBe(luma);
    expect(pickNearTwin(luma, [meetup])).toBe(meetup);
  });

  it('does not infer a shared occurrence from a partial venue, room, or missing time', () => {
    expect(isNearTwin({ ...meetup, venue: 'Bitshala' }, luma)).toBe(false);
    expect(isNearTwin({ ...meetup, title: 'Dev Days' }, { ...luma, title: 'Dev Days' })).toBe(false);
    expect(isNearTwin(meetup, { ...luma, venue: 'Bitshala Bitspace, Hall B, Service Rd' })).toBe(false);
    expect(isNearTwin(meetup, { ...luma, venue: 'Bitshala Bitspace, HSR Layout' })).toBe(false);
    expect(isNearTwin(meetup, { ...luma, dateOnlyStart: true })).toBe(false);
    expect(isNearTwin(meetup, { ...luma, startDateTime: at('2026-12-19T11:00:00Z') })).toBe(false);
    expect(isNearTwin(meetup, { ...luma, city: 'Mumbai' })).toBe(false);
  });

  it('matches a date-only KTPO cross-post and keeps the precise organizer start', () => {
    const title = 'Grace Hopper Celebration India 2027';
    const organizer = {
      ...s(title, '2027-01-20T03:30:00Z', 'company'),
      venue: 'Karnataka Trade Promotion Organisation (KTPO), Whitefield',
    };
    const listing = {
      ...s(title, '2027-01-20T13:30:00Z', 'allevents', 'Bangalore'),
      venue: 'KARNATAKA TRADE PROMOTION ORGANISATION', dateOnlyStart: true,
    };
    expect(pickNearTwin(organizer, [listing])).toBe(listing);
    expect(pickNearTwin(listing, [organizer])).toBe(organizer);
    expect(isNearTwin(organizer, { ...listing, venue: 'KTPO, Whitefield' })).toBe(true);
    expect(preciseTimingUpgrade(listing, organizer)?.startDateTime).toEqual(organizer.startDateTime);
    expect(preciseTimingUpgrade(organizer, listing)).toBeNull();
    expect(isNearTwin(organizer, { ...listing, dateOnlyStart: false })).toBe(false);
    expect(isNearTwin(organizer, { ...listing, venue: 'KTPO, Hall A' })).toBe(false);
    expect(isNearTwin({ ...organizer, venue: 'KTPO, Hall A' }, { ...listing, venue: 'KTPO, Hall B' })).toBe(false);
  });

  const original: MatchSighting = {
    ...s('5-year bet: Long horizon roadmapping when you can’t push an update', '2026-12-20T13:30:00Z', 'eventbrite'),
    dateOnlyStart: true, venue: 'CMR Institute of Technology',
    description: 'A workshop on planning a hardware roadmap for products that cannot be updated after launch.',
    sourceEventId: 'https://www.eventbrite.com/e/5-year-bet-tickets-2006367962586',
  };
  const repost = {
    ...original, title: 'IC : ' + original.title,
    sourceEventId: 'https://www.eventbrite.com/e/ic-5-year-bet-tickets-2006113067187',
  };

  it('matches a labelled Eventbrite repost backed by identical copy, date and venue', () => {
    expect(pickNearTwin(original, [repost])).toBe(repost);
    expect(pickNearTwin(repost, [original])).toBe(original);
  });

  const ticket: MatchSighting = {
    ...original, sourceUrl: original.sourceEventId,
    startDateTime: at('2026-12-20T10:30:00Z'), dateOnlyStart: false,
  };
  const industryConnect: MatchSighting = {
    ...s(repost.title, '2026-12-20T10:30:00Z', 'meetup', 'Bangalore'),
    sourceUrl: 'https://www.meetup.com/lead-like-a-product-manager/events/317772688/',
    sourceEventId: 'event_317772688@meetup.com', venue: 'CMRIT College',
  };

  it('matches the precise Industry Connect session across numbered Meetup and Eventbrite pages', () => {
    expect(pickNearTwin(industryConnect, [ticket])).toBe(ticket);
    expect(pickNearTwin(ticket, [industryConnect])).toBe(industryConnect);
    expect(isNearTwin(ticket, { ...industryConnect, sourceEventId: industryConnect.sourceUrl })).toBe(true);
  });

  it('does not infer a shared IC session from weak evidence or conflicting venues, times or IDs', () => {
    for (const changed of [
      { title: 'PM : ' + ticket.title }, { title: industryConnect.title + ' – part 2' },
      { venue: 'CMRIT College, Room 2' }, { venue: 'CMRIT' }, { venue: undefined }, { city: 'Mumbai' },
      { createdByUserId: 'member' }, { dateOnlyStart: true }, { source: 'eventbrite' },
      { startDateTime: at('2026-12-20T10:31:00Z') }, { startDateTime: at('2026-12-21T10:30:00Z') },
      { sourceEventId: 'event_111@meetup.com' }, { sourceUrl: 'https://meetup.com.example.org/test/events/317772688/' },
      { sourceUrl: 'https://www.meetup.com/test/events/' },
    ]) expect(isNearTwin(ticket, { ...industryConnect, ...changed })).toBe(false);
    for (const changed of [
      { venue: 'CMR Institute of Technology, Hall B' }, { venue: undefined }, { dateOnlyStart: true },
      { source: 'meetup' }, { sourceUrl: 'https://eventbrite.com.example.org/e/5-year-bet-tickets-2006367962586' },
      { sourceUrl: undefined }, { sourceEventId: 'https://www.eventbrite.com/e/other-tickets-123' },
    ]) expect(isNearTwin({ ...ticket, ...changed }, industryConnect)).toBe(false);
    expect(isNearTwin({ ...ticket, title: 'AI Summit' }, { ...industryConnect, title: 'IC : AI Summit' })).toBe(false);
  });

  it('does not weaken distinct platform IDs for other listings or conflicting details', () => {
    for (const changed of [
      { title: original.title }, { title: 'PM : ' + original.title }, { sourceEventId: 'native-b' },
      { source: 'meetup' }, { venue: undefined }, { venue: 'Other Institute' }, { city: 'Delhi' },
      { dateOnlyStart: false }, { startDateTime: at('2026-12-21T13:30:00Z') },
      { description: undefined }, { description: original.description + ' Session B' }, { createdByUserId: 'u1' },
    ]) {
      expect(isNearTwin(original, { ...repost, ...changed })).toBe(false);
    }
    expect(isNearTwin({ ...original, description: 'Workshop' }, { ...repost, description: 'Workshop' })).toBe(false);
    const noise = 'Bengaluru AI Event 2026 Edition';
    expect(isNearTwin({ ...original, title: noise }, { ...repost, title: 'IC : ' + noise })).toBe(false);
  });
});

describe('isNearTwin — the pairs that must STAY SEPARATE', () => {
  it('keeps numbered editions apart (#107 vs #108), even on one day', () => {
    expect(
      isNearTwin(
        s('React Meetup #107', '2026-10-10T12:30:00Z', 'meetup'),
        s('React Meetup #108', '2026-10-10T12:30:00Z', 'luma')
      )
    ).toBe(false);
  });

  it('keeps two PRECISE same-title sightings on consecutive days apart (the live Dev Days pair)', () => {
    // meetup 10 Oct 10:00 at JRC Palladio, luma 9 Oct 10:00 at Alliance University.
    expect(
      isNearTwin(
        s('Dev Days | Bangalore, India', '2026-10-10T04:30:00Z', 'meetup'),
        s('Dev Days | Bangalore, India', '2026-10-09T04:30:00Z', 'luma')
      )
    ).toBe(false);
  });

  it('keeps a nightly run of one show apart', () => {
    expect(
      isNearTwin(
        s('Comedy Night', '2026-10-10T14:30:00Z', 'district'),
        s('Comedy Night', '2026-10-11T14:30:00Z', 'allevents')
      )
    ).toBe(false);
  });

  it('refuses a date-only match TWO IST days away', () => {
    expect(
      isNearTwin(
        GIDS_DEVEVENTS,
        { ...GIDS_COMPANY, startDateTime: at('2027-04-25T10:00:00Z') }
      )
    ).toBe(false);
  });

  it('keeps a weekly series apart', () => {
    expect(
      isNearTwin(
        s('droidCon India', '2026-11-20T00:00:00.000Z', 'devevents'),
        s('droidCon India', '2026-11-27T04:30:00Z', 'meetup')
      )
    ).toBe(false);
  });

  it('refuses when the cities disagree', () => {
    expect(isNearTwin(GIDS_DEVEVENTS, { ...GIDS_COMPANY, city: 'Chennai' })).toBe(false);
  });

  it('never matches a hand-entered event, from either side (CLAUDE.md §12)', () => {
    expect(isNearTwin(GIDS_DEVEVENTS, { ...GIDS_COMPANY, createdByUserId: 'u1' })).toBe(false);
    expect(isNearTwin({ ...GIDS_DEVEVENTS, createdByUserId: 'u1' }, GIDS_COMPANY)).toBe(false);
  });

  it('strips only the event\'s OWN year — a different year is a different title', () => {
    expect(
      isNearTwin(
        s('Summit 2026 Retrospective', '2027-04-27T00:00:00.000Z', 'devevents'),
        s('Summit Retrospective', '2027-04-27T04:30:00Z', 'company')
      )
    ).toBe(false);
  });

  it('does not treat a non-date-only source at 00:00Z as date-only', () => {
    // A real 05:30 IST start from Meetup is precise; the ±1 day window must not open for it.
    expect(
      isNearTwin(
        s('Sunrise Run Club', '2026-10-10T00:00:00.000Z', 'meetup'),
        s('Sunrise Run Club', '2026-10-11T00:30:00Z', 'luma')
      )
    ).toBe(false);
  });

  it('never matches on a title that is nothing but the year', () => {
    expect(
      isNearTwin(
        s('2026', '2026-10-10T00:00:00.000Z', 'devevents'),
        s('2026', '2026-10-10T04:30:00Z', 'meetup')
      )
    ).toBe(false);
  });

  it('never matches on a leftover too short to be an identity ("AI 2026" -> "ai")', () => {
    expect(
      isNearTwin(
        s('AI 2026', '2026-10-10T00:00:00.000Z', 'devevents'),
        s('AI', '2026-10-10T04:30:00Z', 'meetup')
      )
    ).toBe(false);
  });
});

describe('matchTitle / isDateOnlyStart', () => {
  it('folds the GIDS titles to one comparison string', () => {
    expect(matchTitle(GIDS_COMPANY.title, GIDS_COMPANY.startDateTime)).toBe(
      'great international developer summit gids'
    );
    expect(matchTitle(GIDS_DEVEVENTS.title, GIDS_DEVEVENTS.startDateTime)).toBe(
      'great international developer summit gids'
    );
  });

  it('is date-only only for a date-only source AT UTC midnight', () => {
    expect(isDateOnlyStart('devevents', at('2027-04-27T00:00:00.000Z'))).toBe(true);
    expect(isDateOnlyStart('devevents', at('2027-04-27T04:30:00.000Z'))).toBe(false);
    expect(isDateOnlyStart('meetup', at('2027-04-27T00:00:00.000Z'))).toBe(false);
  });
});

describe('pickNearTwin', () => {
  it('ranks a live sighting above superseded aliases without losing suppression or breaking ties', () => {
    const alias = { ...GIDS_COMPANY, supersededBy: 'live-id' };
    const live = { ...GIDS_COMPANY, supersededBy: null };
    expect(pickNearTwin(GIDS_DEVEVENTS, [alias, live])).toBe(live);
    expect(pickNearTwin(GIDS_DEVEVENTS, [live, alias])).toBe(live);
    expect(pickNearTwin(GIDS_DEVEVENTS, [alias])).toBe(alias);
    expect(pickNearTwin(GIDS_DEVEVENTS, [alias, live, { ...live }])).toBeUndefined();
    expect(pickNearTwin(GIDS_DEVEVENTS, [alias, { ...GIDS_COMPANY, deletedAt: new Date() }])).toBeUndefined();
  });

  it('prefers the live survivor, preserves suppression and refuses ambiguous live matches', () => {
    const removed = { ...GIDS_COMPANY, deletedAt: new Date('2027-01-15') };
    expect(pickNearTwin(GIDS_DEVEVENTS, [removed, GIDS_COMPANY])).toBe(GIDS_COMPANY);
    expect(pickNearTwin(GIDS_DEVEVENTS, [removed])).toBe(removed);
    expect(pickNearTwin(GIDS_DEVEVENTS, [GIDS_COMPANY, removed, { ...GIDS_COMPANY }])).toBeUndefined();
  });

  it('prefers the same IST day over an adjacent one', () => {
    const incoming = s('droidCon India', '2026-11-20T00:00:00.000Z', 'devevents');
    // 23:30 IST on the 19th — CLOSER in milliseconds than the same-day candidate, so this only
    // passes if the day rank really outranks raw distance.
    const dayBefore = s('droidCon India', '2026-11-19T18:00:00Z', 'meetup');
    const sameDay = s('droidCon India', '2026-11-20T12:30:00Z', 'luma');
    expect(pickNearTwin(incoming, [dayBefore, sameDay])).toBe(sameDay);
  });

  it('returns undefined when nothing qualifies', () => {
    expect(pickNearTwin(GIDS_DEVEVENTS, [{ ...GIDS_COMPANY, city: 'Pune' }])).toBeUndefined();
  });
});

describe('preciseTimingUpgrade', () => {
  it('adopts a precise start on the same IST day over a date-only one', () => {
    const existing = { source: 'devevents', startDateTime: at('2026-11-20T00:00:00.000Z') };
    const incoming = {
      source: 'meetup',
      startDateTime: at('2026-11-20T03:30:00Z'),
      endDateTime: at('2026-11-20T12:30:00Z'),
    };
    expect(preciseTimingUpgrade(existing, incoming)).toEqual({
      startDateTime: incoming.startDateTime,
      endDateTime: incoming.endDateTime,
    });
  });

  it('never moves the day — GIDS keeps the 27th its organiser page states', () => {
    expect(preciseTimingUpgrade(GIDS_DEVEVENTS, GIDS_COMPANY)).toBeNull();
  });

  it('never downgrades a precise start to a date-only one', () => {
    expect(
      preciseTimingUpgrade(
        { source: 'meetup', startDateTime: at('2026-11-20T03:30:00Z') },
        { source: 'devevents', startDateTime: at('2026-11-20T00:00:00.000Z') }
      )
    ).toBeNull();
  });

  it('treats two date-only sightings as no upgrade at all', () => {
    expect(
      preciseTimingUpgrade(
        { source: 'devevents', startDateTime: at('2026-11-20T00:00:00.000Z') },
        { source: 'devevents', startDateTime: at('2026-11-20T00:00:00.000Z') }
      )
    ).toBeNull();
  });

  it('does not re-upgrade a devevents row whose time was already made precise', () => {
    expect(
      preciseTimingUpgrade(
        { source: 'devevents', startDateTime: at('2026-11-20T03:30:00Z') },
        { source: 'luma', startDateTime: at('2026-11-20T08:30:00Z') }
      )
    ).toBeNull();
  });
});

describe('JSON-LD zoneless date-times are IST, not the runner\'s zone', () => {
  // Run as the daily cron does — on a UTC GitHub runner. On a laptop in IST the bug is invisible,
  // because the process zone happens to be the right one; that is how it shipped.
  const previousTZ = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = 'UTC';
  });
  afterAll(() => {
    if (previousTZ === undefined) delete process.env.TZ;
    else process.env.TZ = previousTZ;
  });

  const node = (startDate: string, endDate?: string) =>
    eventNodeToRawEvent(
      { '@type': 'Event', name: 'GIDS', startDate, ...(endDate ? { endDate } : {}) },
      { baseUrl: 'https://developersummit.com/', source: 'company' }
    );

  it('pins developersummit.com\'s "2027-04-26 10:00:00" to 10:00 IST', () => {
    const raw = node('2027-04-26 10:00:00', '2027-04-29 20:00:00');
    expect(raw?.startDateTime?.toISOString()).toBe('2027-04-26T04:30:00.000Z');
    expect(raw?.endDateTime?.toISOString()).toBe('2027-04-29T14:30:00.000Z');
  });

  it('pins the T-separated and minute-precision forms too', () => {
    expect(node('2027-04-26T10:00')?.startDateTime?.toISOString()).toBe('2027-04-26T04:30:00.000Z');
  });

  it('leaves values with an explicit zone exactly as they were', () => {
    expect(node('2027-04-26T10:00:00Z')?.startDateTime?.toISOString()).toBe('2027-04-26T10:00:00.000Z');
    expect(node('2027-04-26T10:00:00+01:00')?.startDateTime?.toISOString()).toBe(
      '2027-04-26T09:00:00.000Z'
    );
  });
});
