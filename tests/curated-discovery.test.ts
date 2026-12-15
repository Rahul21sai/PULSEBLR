import { describe, expect, it } from 'vitest';
import { claimCuratedOccurrence, curatedOccurrenceKey } from '@/lib/events/curated-occurrence';
import { buildEventFilter, buildSort, visibilityClause } from '@/lib/events/query';
import { offTopicScrapedListing } from '@/lib/events/off-topic';
import { withdrawnGids } from '@/lib/events/withdrawn-editions';
import { NON_BENGALURU_CITY_VALUE } from '@/lib/scrapers/core/geo';

describe('curated discovery', () => {
  const launch = {
    title: 'Engineering meetup',
    venue: 'Sample Workspace',
    organizer: 'Independent community',
    startDateTime: '2027-01-01T12:30:00.000Z',
  };

  it('claims one exact occurrence even when the copy uses another timezone or casing', () => {
    const seen = new Set<string>();
    expect(claimCuratedOccurrence(launch, seen)).toBe(true);
    expect(claimCuratedOccurrence({
      ...launch, title: ' Engineering   Meetup ', startDateTime: '2027-01-01T18:00:00+05:30',
    }, seen)).toBe(false);
  });

  it('retains different sessions and does not infer identity for incomplete venue or time', () => {
    const key = curatedOccurrenceKey(launch);
    expect(curatedOccurrenceKey({ ...launch, startDateTime: '2027-01-02T12:30:00.000Z' })).not.toBe(key);
    expect(curatedOccurrenceKey({ ...launch, organizer: 'Other organizer' })).not.toBe(key);
    expect(curatedOccurrenceKey({ ...launch, venue: '' })).toBeNull();
    expect(curatedOccurrenceKey({ ...launch, dateOnlyStart: true })).toBeNull();
  });

  it('limits duplicate, off-city and cancellation suppression to shared listings', () => {
    const filter = buildEventFilter({ techOnly: true, includeOngoing: true }, 'owner');
    expect(filter.$and).toContainEqual({ $nor: [{
      $and: [
        visibilityClause(null),
        { $or: [
          { tags: { $in: ['__cancelled', '__postponed'] } },
          withdrawnGids,
          { supersededBy: { $type: 'objectId' } },
          offTopicScrapedListing,
          { city: NON_BENGALURU_CITY_VALUE },
        ] },
      ],
    }] });
    expect(filter.$and).toContainEqual(visibilityClause('owner'));
    expect(offTopicScrapedListing.source).toEqual({ $exists: true, $ne: 'manual' });
    expect(offTopicScrapedListing).not.toHaveProperty('createdByUserId');
    expect(NON_BENGALURU_CITY_VALUE.test(' Pune, Maharashtra ')).toBe(true);
    expect(NON_BENGALURU_CITY_VALUE.test('Bengaluru')).toBe(false);
    expect(NON_BENGALURU_CITY_VALUE.test('Mysore Road')).toBe(false);
    expect(buildSort('soonest', false)).toEqual({ startDateTime: 1 });
    expect(buildSort('newest', false)).toEqual({ createdAt: -1 });
  });
});
