import { describe, expect, it } from 'vitest';
import { shortlist } from '../scripts/review-platform-events';
import type { RawEvent } from '../lib/scrapers/core/types';

const now = new Date('2026-12-16T00:00:00Z');
const example: RawEvent = {
  title: 'Cloud engineering day', city: 'Bengaluru', description: 'Developer talks',
  source: 'eventbrite', sourceUrl: 'https://www.eventbrite.com/e/cloud-engineering-day-tickets-12345678?ref=launch',
  startDateTime: new Date('2027-01-01T20:00:00Z'), timezone: 'Asia/Kolkata',
};
const district: RawEvent = {
  ...example, source: 'district', sourceUrl: 'https://www.district.in/events/cloud-engineering-day-buy-tickets',
};

describe('read-only directory review', () => {
  it('outputs clean ticket links and IST dates once across directories, preserving later sessions', () => {
    const later = new Date('2027-01-03T07:00:00Z');
    expect(shortlist([example, district, { ...district, startDateTime: later }], now)).toEqual([
      { day: '2027-01-02', title: example.title, url: example.sourceUrl.split('?')[0] },
      { day: '2027-01-03', title: district.title, url: district.sourceUrl },
    ]);
  });

  it('rejects unrelated, unsafe, nonlocal, expired and unavailable leads', () => {
    expect(shortlist([
      { ...example, title: 'Weekend picnic' }, { ...example, city: 'Chennai' },
      { ...example, sourceUrl: 'https://www.eventbrite.com.example.org/e/cloud-1234' },
      { ...example, rawFormat: 'online' }, { ...example, soldOut: true },
      { ...example, startDateTime: new Date('2026-12-10T00:00:00Z') },
    ], now)).toEqual([]);
  });

  it('recognizes the reviewed summit when the directory starts serving it again', () => {
    expect(shortlist([{
      ...example, title: 'Tech & Innovation Summit 2027',
      sourceUrl: 'https://www.eventbrite.com/e/tech-innovation-summit-2027-tickets-2006479818149?aff=city',
      startDateTime: new Date('2027-03-16T04:30:00Z'),
    }], now)).toEqual([]);
  });
});
