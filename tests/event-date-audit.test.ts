import { describe, expect, it } from 'vitest';
import sift from 'sift';
import { compareSource, dateIssues, needsEndRepair, scrapedPublicOnly } from '@/lib/admin/event-date-audit';

const start = new Date('2027-01-09T08:30:00Z');
const end = new Date('2027-01-09T12:30:00Z');
const before = new Date('2026-12-05T12:30:00Z');
const row = {
  source: 'luma', sourceUrl: 'https://luma.com/example', title: 'Developer meetup',
  startDateTime: start, endDateTime: before,
};
function schedule(...entries: Record<string, unknown>[]) {
  const nodes = entries.map(entry => ({
    '@type': 'Event', name: row.title, startDate: '2027-01-09T14:00:00+05:30',
    endDate: '2027-01-09T18:00:00+05:30', ...entry,
  }));
  return compareSource(row, '<script type="application/ld+json">' + JSON.stringify(nodes) + '</script>', row.sourceUrl);
}

describe('production date audit', () => {
  it('separates impossible dates from unusual schedules and registration deadlines', () => {
    expect(dateIssues(row, +before)).toEqual(['reversed']);
    expect(needsEndRepair(row)).toBe(true);
    expect(needsEndRepair({ ...row, endDateTime: new Date(NaN) })).toBe(true);
    expect(dateIssues({ ...row, startDateTime: new Date(NaN) }, +before)).toEqual(['invalidStart']);
    expect(needsEndRepair({ ...row, startDateTime: new Date(NaN) })).toBe(false);
    expect(needsEndRepair({ ...row, endDateTime: null })).toBe(false);
    expect(needsEndRepair({ ...row, endDateTime: start })).toBe(false);
    expect(dateIssues({ ...row, endDateTime: end, registrationDeadline: new Date(+end + 1) }, +before))
      .toEqual(['deadlineAfterEnd']);
    expect(dateIssues({ ...row, endDateTime: new Date(+end + 31 * 86400000) }, 0))
      .toEqual(['distantStart', 'longSpan']);
  });

  it('checks both legacy and public scraped rows while excluding all member and retired records', () => {
    const matches = sift<Record<string, unknown>>(scrapedPublicOnly);
    expect(matches(row)).toBe(true);
    expect(matches({ ...row, visibility: 'public' })).toBe(true);
    for (const change of [
      { createdByUserId: 'user', visibility: 'public' }, { createdByUserId: null }, { source: 'manual' },
      { visibility: 'pending' }, { visibility: 'private' }, { deletedAt: before }, { supersededBy: 'other' },
    ]) expect(matches({ ...row, ...change })).toBe(false);
  });

  it('uses the exact occurrence across time zones', () => {
    expect(schedule({}, { startDate: before })).toEqual({ status: 'differentEnd', verifiedEnd: end });
    expect(schedule({ name: 'A different event' }).verifiedEnd).toBeUndefined();
    expect(schedule({ startDate: before }).status).toBe('differentStart');
  });

  it('rejects ambiguous, cancelled and malformed replacements', () => {
    expect(schedule({}, { endDate: new Date(+end + 3600000) }).verifiedEnd).toBeUndefined();
    expect(schedule({ eventStatus: 'https://schema.org/EventCancelled' }).verifiedEnd).toBeUndefined();
    expect(schedule({ endDate: before }).verifiedEnd).toBeUndefined();
    expect(schedule({ endDate: null }).verifiedEnd).toBeUndefined();
  });
});
