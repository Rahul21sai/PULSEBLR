import { describe, expect, it, vi } from 'vitest';
import sift from 'sift';
import { compareSource, enrichPublishedTimes } from '@/lib/scrapers/core/published-time';
import { safeFetch } from '@/lib/security/safe-fetch';
import { dateIssues, needsEndRepair, scrapedPublicOnly } from '@/lib/admin/event-date-audit';

vi.mock('@/lib/security/safe-fetch', () => ({ safeFetch: vi.fn() }));

const start = new Date('2027-01-09T08:30:00Z');
const end = new Date('2027-01-09T12:30:00Z');
const before = new Date('2026-12-05T12:30:00Z');
const row = {
  source: 'luma', sourceUrl: 'https://luma.com/example', title: 'Developer meetup',
  startDateTime: start, endDateTime: before,
};
function scheduleHtml(...entries: Record<string, unknown>[]) {
  const nodes = entries.map(entry => ({
    '@type': 'Event', name: row.title, startDate: '2027-01-09T14:00:00+05:30',
    endDate: '2027-01-09T18:00:00+05:30', ...entry,
  }));
  return '<script type="application/ld+json">' + JSON.stringify(nodes) + '</script>';
}
function schedule(...entries: Record<string, unknown>[]) {
  return compareSource(row, scheduleHtml(...entries), row.sourceUrl);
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

describe('date-only event precision', () => {
  const sourceUrl = 'https://www.eventbrite.com/e/sample-tickets-1234567890';
  const listing = {
    source: 'eventbrite', sourceUrl, title: row.title,
    startDateTime: new Date('2027-01-09T13:30:00Z'), dateOnlyStart: true,
  };

  it('restores a single timed occurrence with the same title and IST day', () => {
    expect(compareSource(listing, scheduleHtml({ url: sourceUrl }), sourceUrl))
      .toEqual({ status: 'preciseTime', verifiedStart: start, verifiedEnd: end });
  });

  it.each([
    ['different title', { name: 'A different event' }],
    ['next IST day', { startDate: '2027-01-09T19:00:00Z', endDate: '2027-01-09T21:00:00Z' }],
    ['reversed end', { endDate: before }],
    ['missing end', { endDate: null }],
  ] as const)('does not infer a time for a %s', (_, change) => {
    const html = scheduleHtml({ url: sourceUrl, ...change });
    expect(compareSource(listing, html, sourceUrl).verifiedStart).toBeUndefined();
  });

  it('ignores a different ticket linked from the same page', () => {
    const html = scheduleHtml({ url: sourceUrl + '9' });
    expect(compareSource(listing, html, sourceUrl).verifiedStart).toBeUndefined();
  });

  it('does not select among multiple performances on the same IST day', () => {
    const html = scheduleHtml({ url: sourceUrl }, {
      url: sourceUrl, startDate: '2027-01-09T14:30:00Z', endDate: '2027-01-09T16:30:00Z',
    });
    expect(compareSource(listing, html, sourceUrl).verifiedStart).toBeUndefined();
  });

  it('preserves an explicit start even when it falls at the placeholder hour', () => {
    const precise = { ...listing, dateOnlyStart: false };
    expect(compareSource(precise, scheduleHtml({ url: sourceUrl }), sourceUrl).verifiedStart).toBeUndefined();
  });

  it('enriches eligible ticket pages only, preserving the original on a redirect or failure', async () => {
    const ticket = { ...listing, isTechEvent: true };
    const copy = { ...ticket };
    const unavailable = { ...ticket };
    const page = {
      status: 200, contentType: 'text/html', body: scheduleHtml({ url: sourceUrl }),
      truncated: false, finalUrl: sourceUrl,
    };
    vi.mocked(safeFetch).mockResolvedValueOnce(page)
      .mockResolvedValueOnce({ ...page, finalUrl: sourceUrl + '9' })
      .mockRejectedValueOnce(new Error('offline'));
    expect(await enrichPublishedTimes([
      ticket, copy, unavailable, { ...ticket, isTechEvent: false }, { ...ticket, source: 'manual' },
    ])).toBe(1);
    expect(safeFetch).toHaveBeenCalledTimes(3);
    expect(ticket).toMatchObject({ startDateTime: start, endDateTime: end, dateOnlyStart: false });
    expect(copy).toMatchObject(listing);
    expect(unavailable).toMatchObject(listing);
  });

  it('treats different date-only anchors on the same IST day as agreement', () => {
    const midnight = { ...listing, startDateTime: new Date('2027-01-08T18:30:00Z') };
    const html = scheduleHtml({ url: sourceUrl, startDate: '2027-01-09', endDate: null });
    expect(compareSource(midnight, html, sourceUrl)).toEqual({ status: 'dayAgrees' });
  });
});
