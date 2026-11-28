import { describe, expect, it } from 'vitest';
import { trackerAgenda, trackerTiming } from '@/lib/tracker/agenda';

const now = Date.parse('2026-11-28T19:00:00Z'); // 00:30 Sunday in Bengaluru.
const event = (id: string, startDateTime: string, endDateTime?: string, timeTba?: boolean) =>
  ({ _id: id, title: id, startDateTime, endDateTime, timeTba });
const tomorrow = event('tomorrow', '2026-11-29T18:45:00Z');
const happening = event('underway', '2026-11-28T17:00:00Z', '2026-11-28T19:15:00Z');
const later = event('later today', '2026-11-29T02:45:00Z');
const dateOnly = event('time tba', '2026-11-29T00:00:00Z', undefined, true);
const multiDay = event('multi-day', '2026-11-27T00:00:00Z', '2026-11-29T00:00:00Z', true);
const invalid = event('invalid', 'unknown');
const entry = (eventId: ReturnType<typeof event> | null, status = 'New') => ({ eventId, status });

describe('Tracker agenda', () => {
  it('shows live events first, then appointments in IST day order, with date-only plans last each day', () => {
    const rows = trackerAgenda([tomorrow, dateOnly, later, multiDay, happening].map(e => entry(e)), now);
    expect(rows.map(row => row.event._id)).toEqual(['underway', 'later today', 'multi-day', 'time tba', 'tomorrow']);
    expect(rows[0]).toMatchObject({ live: true, day: '2026-11-29' });
    expect(rows[2]).toMatchObject({ live: false, day: '2026-11-29' });
    expect(rows[4].day).toBe('2026-11-30');
  });

  it('keeps a date-only event through its final IST day, without inventing a clock time', () => {
    expect(trackerTiming(multiDay, Date.parse('2026-11-29T18:29:59Z'))).toBe('upcoming');
    expect(trackerTiming(multiDay, Date.parse('2026-11-29T18:30:00Z'))).toBe('past');
  });

  it('hides closed stages, unreadable events, invalid dates and completed events from the agenda', () => {
    const ended = event('ended', '2026-11-28T17:00:00Z', '2026-11-28T18:59:00Z');
    const rows = trackerAgenda([
      entry(null), entry(invalid), entry(ended), entry(later, 'Attended'), entry(later, 'Skipped'),
      entry(later, 'Rejected'), entry(later, 'unknown'), entry(later, 'Confirmed'),
    ], now);
    expect(rows.map(row => row.status)).toEqual(['Confirmed']);
  });

  it('handles missing and invalid end times without assuming the event is still underway', () => {
    const start = '2026-11-28T18:00:00Z';
    expect(trackerTiming(event('no-end', start), now)).toBe('past');
    expect(trackerTiming(event('invalid-end', start, 'unknown'), now)).toBe('past');
    expect(trackerTiming(event('invalid-range', start, '2026-11-28T17:30:00Z'), now)).toBe('past');
  });
});
