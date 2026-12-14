import { describe, it, expect } from 'vitest';
import {
  dateBlockIST,
  dayKeyIST,
  istDaysSpanned,
  locationLabel,
  priceLabel,
  shortDateIST,
  stripMarkdown,
} from '@/lib/format';

describe('event listing and detail prices', () => {
  it('never advertises a ticket with a missing price as free', () => {
    expect(priceLabel({ isFree: false })).toBe('Price unlisted');
    expect(priceLabel({ isFree: false, price: 0 })).toBe('Price unlisted');
    expect(priceLabel({ isFree: null })).toBe('Price unconfirmed');
    expect(priceLabel({ isFree: true })).toBe('Free');
    expect(priceLabel({ price: 400, priceMax: 700 })).toBe('₹400–700');
  });
});

/**
 * `istDaysSpanned` decides whether the time rail prints an end time or a `+Nd` badge, so getting
 * it wrong shows a multi-day event as ending before it began. It is pinned here rather than left
 * to the browser check that found the bug, because the failure is silent: a wrong 0 renders a
 * plausible-looking end time and nothing throws.
 *
 * Every case below is expressed in UTC and reasoned about in IST (UTC+5:30), because that offset
 * is the whole point — see the second block.
 */
describe('istDaysSpanned', () => {
  it('is 0 for an event that starts and ends on the same IST day', () => {
    // 09:30 → 19:30 IST on 15 Aug.
    expect(istDaysSpanned('2026-08-15T04:00:00Z', '2026-08-15T14:00:00Z')).toBe(0);
  });

  it('is 0 when start and end are identical', () => {
    expect(istDaysSpanned('2026-08-15T04:00:00Z', '2026-08-15T04:00:00Z')).toBe(0);
  });

  it('never returns a negative span when the end precedes the start', () => {
    // Real corpus data does contain reversed ranges. A negative would render as "+-1d".
    expect(istDaysSpanned('2026-08-15T14:00:00Z', '2026-08-15T04:00:00Z')).toBe(0);
  });

  it('accepts Date objects as well as ISO strings', () => {
    expect(
      istDaysSpanned(new Date('2026-08-15T04:00:00Z'), new Date('2026-08-17T04:00:00Z'))
    ).toBe(2);
  });

  /**
   * THE REASON THIS IS DERIVED FROM `dayKeyIST` AND NOT FROM A MILLISECOND SUBTRACTION.
   *
   * Both timestamps below are the same UTC day, so any UTC-based or duration-based calculation
   * answers 0. In IST they straddle midnight, and the reader needs to be told the end is
   * tomorrow. CLAUDE.md's rule — never format an event time with the ambient locale, because a
   * server in UTC puts a 9 PM IST event on the wrong day — applies to spans too.
   */
  it('counts an IST day boundary that is NOT a UTC day boundary', () => {
    const start = '2026-08-15T16:00:00Z'; // 21:30 IST, 15 Aug
    const end = '2026-08-15T19:30:00Z'; // 01:00 IST, 16 Aug — same UTC day
    expect(dayKeyIST(start)).toBe('2026-08-15');
    expect(dayKeyIST(end)).toBe('2026-08-16');
    expect(istDaysSpanned(start, end)).toBe(1);
  });

  it('measures calendar days, not elapsed hours', () => {
    // Two hours long, but it ends on the next IST day, which is what the badge reports.
    expect(istDaysSpanned('2026-08-15T17:00:00Z', '2026-08-15T19:00:00Z')).toBe(1);
  });

  /**
   * The case that made the bug visible. Conference sources publish DATE-ONLY values, which parse
   * as UTC midnight = 05:30 IST — so a three-day summit rendered "05:30 / 05:30", identical start
   * and end, reading as a data error rather than a long event.
   */
  it('spans a date-only multi-day conference correctly', () => {
    const start = '2026-04-28T00:00:00Z';
    const end = '2026-04-30T00:00:00Z';
    // Both really do format to the same clock time — this is not a contrived fixture.
    expect(dayKeyIST(start)).toBe('2026-04-28');
    expect(dayKeyIST(end)).toBe('2026-04-30');
    expect(istDaysSpanned(start, end)).toBe(2);
  });

  it('handles a span across a month boundary', () => {
    expect(istDaysSpanned('2026-09-30T15:00:00Z', '2026-10-02T15:00:00Z')).toBe(2);
  });
});

/**
 * `dateBlockIST` is what a coverless event's card shows INSTEAD of a two-letter monogram, and 40%
 * of the first twenty ranked rows have no cover — so this is the feed's most visible type, not an
 * edge case. It is pinned here for two reasons, both silent failures:
 *
 *   1. A component that reached for `new Date().getDate()` would use the BROWSER's zone. A 00:30
 *      IST event would then render the previous day's number on a UTC server, which looks like a
 *      plausible date rather than like a bug.
 *   2. The month abbreviation has to MATCH `shortDateIST`, which the time rail prints one gutter
 *      away on the same row. `en-IN` says "Sept" where `en-US` says "Sep"; two spellings of one
 *      month, 40px apart, read as a rendering fault.
 */
describe('dateBlockIST', () => {
  it('splits an evening event into day, month and weekday', () => {
    // 19:00 IST on Tuesday 15 September 2026.
    expect(dateBlockIST('2026-09-15T13:30:00Z')).toEqual({
      day: '15',
      month: 'Sept',
      weekday: 'Tue',
    });
  });

  it('agrees with the rail gutter about how the month is spelled', () => {
    // The tile and `shortDateIST` sit on the same row. If these ever disagree, one of them has
    // been given a different locale.
    const d = '2026-09-15T13:30:00Z';
    const { day, month } = dateBlockIST(d);
    expect(shortDateIST(d)).toBe(`${day} ${month}`);
    // And the four-character form really is what en-IN produces — not an accident of this fixture.
    expect(month).toBe('Sept');
  });

  it('uses the IST day, not the UTC one, across midnight', () => {
    // 21:30 UTC on 15 Sept is 03:00 IST on 16 Sept. The tile must say 16.
    const late = '2026-09-15T21:30:00Z';
    expect(dayKeyIST(late)).toBe('2026-09-16');
    expect(dateBlockIST(late)).toEqual({ day: '16', month: 'Sept', weekday: 'Wed' });
  });

  it('has no leading zero on a single-digit day', () => {
    // The tile is set at up to 72px; "07" would centre differently from "7" and read as a clock.
    expect(dateBlockIST('2026-10-07T13:30:00Z').day).toBe('7');
  });

  it('keeps a date-only conference value on its published day', () => {
    // Conference sources publish date-only values, which parse as UTC midnight = 05:30 IST. That
    // is still the same calendar day, so the tile must not slip backwards.
    expect(dateBlockIST('2026-10-02T00:00:00Z')).toEqual({
      day: '2',
      month: 'Oct',
      weekday: 'Fri',
    });
  });

  it('accepts a Date as well as an ISO string', () => {
    expect(dateBlockIST(new Date('2026-09-15T13:30:00Z')).day).toBe('15');
  });
});

/**
 * `locationLabel` feeds six render sites (feed row, grid card, tracker x2, event detail x2), so a
 * regression here is visible almost everywhere. The repeated-segment cases below are REAL stored
 * venue strings, not invented fixtures — sources join address lines and several append the city
 * more than once.
 */
describe('locationLabel', () => {
  it('collapses a city repeated three times — the worst real case', () => {
    expect(
      locationLabel({ venue: 'To Be Announced, Bangalore, Bangalore, Bangalore', area: 'Other' })
    ).toBe('To Be Announced, Bangalore · Other');
  });

  it('collapses a single trailing repeat', () => {
    expect(
      locationLabel({
        venue: 'Nokia L5 Manyata Business Park, Nagavara, Bengaluru, Bengaluru',
        area: 'Hebbal',
      })
    ).toBe('Nokia L5 Manyata Business Park, Nagavara, Bengaluru · Hebbal');
  });

  it('is case-insensitive, because sources vary the casing of the same segment', () => {
    expect(locationLabel({ venue: 'Some Hall, Bengaluru, BENGALURU, bengaluru' })).toBe(
      'Some Hall, Bengaluru'
    );
  });

  it('keeps the FIRST occurrence, preserving the order the source chose', () => {
    expect(locationLabel({ venue: 'Bengaluru, Indiranagar, Bengaluru' })).toBe(
      'Bengaluru, Indiranagar'
    );
  });

  it('leaves a venue with no repeats untouched', () => {
    const venue = 'Reckonsys Tech Labs Pvt Ltd, Sector 6, Bengaluru';
    expect(locationLabel({ venue, area: 'HSR Layout' })).toBe(`${venue} · HSR Layout`);
  });

  it('does not append the area when the venue already names it', () => {
    expect(locationLabel({ venue: 'WeWork Galaxy, Residency Road', area: 'Residency Road' })).toBe(
      'WeWork Galaxy, Residency Road'
    );
  });

  it('says Online for an online event, whatever the venue holds', () => {
    expect(locationLabel({ format: 'online', venue: 'Bangalore, Bangalore' })).toBe('Online');
  });

  it('falls back through area then city then the city name', () => {
    expect(locationLabel({ area: 'Koramangala' })).toBe('Koramangala');
    expect(locationLabel({ city: 'Bengaluru' })).toBe('Bengaluru');
    expect(locationLabel({})).toBe('Bengaluru');
  });

  it('does not collapse distinct segments that merely look similar', () => {
    expect(locationLabel({ venue: 'Bengaluru Central, Bengaluru South' })).toBe(
      'Bengaluru Central, Bengaluru South'
    );
  });
});

/**
 * THE NEGATIVE CASES ARE THE POINT. A stripper fails by over-matching, and the damage is silent:
 * it does not throw, it just quietly corrupts somebody's description. `snake_case` losing its
 * underscores and `2 * 3` losing its operator are the two that would be noticed last and matter
 * most, so they are pinned first.
 */
describe('stripMarkdown', () => {
  it('removes bold, both asterisk and underscore forms', () => {
    expect(stripMarkdown('**What you will learn:**')).toBe('What you will learn:');
    expect(stripMarkdown('__Details__')).toBe('Details');
  });

  it('removes heading hashes but keeps the heading text and its emoji', () => {
    expect(stripMarkdown('## 🚀 Supercharging Agents with Built-in Tools')).toBe(
      '🚀 Supercharging Agents with Built-in Tools'
    );
    expect(stripMarkdown('###### Deep heading')).toBe('Deep heading');
  });

  it('keeps the link text and drops the URL syntax', () => {
    expect(stripMarkdown('Register [here](https://lu.ma/abc123) today')).toBe(
      'Register here today'
    );
  });

  it('keeps image alt text without a stray exclamation mark', () => {
    expect(stripMarkdown('![Speaker photo](https://x.test/a.png)')).toBe('Speaker photo');
  });

  it('turns list markers into bullets rather than leaving asterisks', () => {
    expect(stripMarkdown('* Why Agentic SDLC matters\n- Second point\n+ Third')).toBe(
      '• Why Agentic SDLC matters\n• Second point\n• Third'
    );
  });

  it('removes blockquote markers, inline code backticks and strikethrough', () => {
    expect(stripMarkdown('> A quote')).toBe('A quote');
    expect(stripMarkdown('Run `npm test` first')).toBe('Run npm test first');
    expect(stripMarkdown('~~cancelled~~ rescheduled')).toBe('cancelled rescheduled');
  });

  it('removes horizontal rules without turning them into bullets', () => {
    expect(stripMarkdown('Before\n---\nAfter')).toBe('Before\n\nAfter');
  });

  it('collapses the blank-line runs that stripping leaves behind', () => {
    expect(stripMarkdown('One\n\n\n\n\nTwo')).toBe('One\n\nTwo');
  });

  // ── negatives ──────────────────────────────────────────────────────────────
  it('does NOT damage snake_case identifiers', () => {
    expect(stripMarkdown('call get_user_profile and set_flag_value')).toBe(
      'call get_user_profile and set_flag_value'
    );
  });

  it('does NOT eat a multiplication asterisk', () => {
    expect(stripMarkdown('Tickets: 2 * 3 = 6 seats')).toBe('Tickets: 2 * 3 = 6 seats');
  });

  it('leaves a bare URL alone', () => {
    expect(stripMarkdown('Details at https://lu.ma/abc123 — see you there')).toBe(
      'Details at https://lu.ma/abc123 — see you there'
    );
  });

  it('leaves ordinary prose untouched', () => {
    const plain = 'Join us for an evening of talks. Food and drinks provided. Doors at 6.';
    expect(stripMarkdown(plain)).toBe(plain);
  });

  it('handles a real Meetup description end to end', () => {
    const raw =
      '**🥂 The Ultimate Weekend Unwind 🏡✨**\n\n' +
      '## What to expect\n\n' +
      '* Live music\n' +
      '* Rooftop views\n\n' +
      'RSVP [on our page](https://meetup.com/x) — limited to 2 * 20 guests.';
    expect(stripMarkdown(raw)).toBe(
      '🥂 The Ultimate Weekend Unwind 🏡✨\n\n' +
        'What to expect\n\n' +
        '• Live music\n' +
        '• Rooftop views\n\n' +
        'RSVP on our page — limited to 2 * 20 guests.'
    );
  });
});
