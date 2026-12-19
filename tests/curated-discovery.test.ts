import { describe, expect, it } from 'vitest';
import sift from 'sift';
import { claimCuratedOccurrence, curatedOccurrenceKey } from '@/lib/events/curated-occurrence';
import { buildEventFilter, buildSort, publicEventScope, visibilityClause } from '@/lib/events/query';
import { discoverySort } from '@/lib/events/discovery-order';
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
          { supersededBy: { $ne: null } },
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
  });

  it.each([false, true])('keeps a saved alias accessible but out of discovery (techOnly=%s)', techOnly => {
    const now = new Date('2026-12-20T00:00:00Z');
    const row = { ...launch, isTechEvent: true, startDateTime: new Date(launch.startDateTime) };
    const alias = { ...row, supersededBy: 'preferred-event' };
    const listed = sift(buildEventFilter({ techOnly }, 'owner', now));
    expect(listed(row)).toBe(true);
    expect(listed({ ...row, supersededBy: null })).toBe(true);
    expect(listed(alias)).toBe(false);
    expect(sift(publicEventScope('owner'))(alias)).toBe(true);
  });

  it('breaks every page boundary tie by event id after the selected ranking', () => {
    const soonest = { startDateTime: 1, _id: 1 };
    expect(buildSort('soonest', false)).toEqual(soonest);
    expect(buildSort('newest', false)).toEqual({ createdAt: -1, _id: 1 });
    expect(buildSort('popular', false)).toEqual({ attendeeCount: -1, ...soonest });
    expect(buildSort('connections', false)).toEqual({ connectionScore: -1, ...soonest });
    expect(buildSort('foryou', false)).toEqual({ connectionScore: -1, ...soonest });
    expect(buildSort('relevance', true)).toEqual({ score: { $meta: 'textScore' }, ...soonest });
    expect(buildSort('relevance', false)).toEqual(soonest);
    expect(Object.keys(discoverySort).at(-1)).toBe('_id');
  });
});
