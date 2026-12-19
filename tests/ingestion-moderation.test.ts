import { describe, expect, it, vi } from 'vitest';
import { reviewedListings } from '../lib/scrapers/core/reviewed-listings';
import { ingestEvents } from '../lib/scrapers/ingestion';
import type { NormalizedEvent } from '../lib/scrapers/normalizer';

const { findOne, create } = vi.hoisted(() => ({ findOne: vi.fn(), create: vi.fn() }));
vi.mock('../lib/mongodb', () => ({ default: async () => undefined }));
vi.mock('../lib/models/Event', () => ({ default: { findOne, create } }));

const trip: NormalizedEvent = {
  title: 'Vietnam holidays', description: 'Day 1: flight from Bengaluru, hotel check-in',
  source: 'meetup', sourceUrl: 'https://example.org/trip', slug: 'trip',
  category: [], tags: [], format: 'offline', hasFood: 'unknown', audience: [], perks: [],
  isFree: false, startDateTime: new Date('2027-02-05T05:30:00Z'), dedupHash: 'trip',
  clusterKey: 'trip', lastSeenAt: new Date(0), seenInSources: ['meetup'],
  isTechEvent: false, companies: [], connectionScore: 0, tagConfidence: 0.45,
};

describe('scraper moderation on subsequent sightings', () => {
  it('repairs a stale high confidence flagship even on a fallback pass', async () => {
    const stored = { ...trip, tagConfidence: 0.99, isTechEvent: true, tier: 'flagship',
      save: vi.fn(), isModified: () => false };
    findOne.mockResolvedValueOnce(stored);
    expect(await ingestEvents([trip])).toMatchObject({ updated: 1, errors: 0 });
    expect(stored.isTechEvent).toBe(false);
    expect(stored.tier).toBeUndefined();
    expect(stored.save).toHaveBeenCalledOnce();
  });

  it('stops retired listings before lookup even after the hash changes', async () => {
    const replays = reviewedListings.map(({ retired }) => ({ ...trip, ...retired, dedupHash: 'changed' }));
    const calls = findOne.mock.calls.length;
    expect(await ingestEvents(replays)).toMatchObject({ duplicates: 6, errors: 0, inserted: 0 });
    expect(findOne).toHaveBeenCalledTimes(calls);
    expect(create).not.toHaveBeenCalled();
  });

  it('does not copy sold-out status from an alternate ticket channel', async () => {
    const stored = { ...trip, soldOut: false, save: vi.fn(), isModified: () => false };
    findOne.mockResolvedValueOnce(stored);
    expect(await ingestEvents([{ ...trip, source: 'eventbrite', soldOut: true }])).toMatchObject({ errors: 0 });
    expect(stored.soldOut).toBe(false);
    findOne.mockResolvedValueOnce(stored);
    expect(await ingestEvents([{ ...trip, soldOut: true }])).toMatchObject({ errors: 0 });
    expect(stored.soldOut).toBe(true);
  });

  it('cannot republish a confirmed duplicate on a fresh model pass', async () => {
    const stored = { ...trip, supersededBy: 'preferred-id', save: vi.fn() };
    findOne.mockResolvedValueOnce(stored);
    expect(await ingestEvents([{ ...trip, isTechEvent: true, tagConfidence: 1 }]))
      .toMatchObject({ duplicates: 1, errors: 0 });
    expect(stored.save).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('leaves removed documents untouched for undo and avoids re-insertion', async () => {
    const stored = { ...trip, deletedAt: new Date(), save: vi.fn() };
    findOne.mockResolvedValueOnce(stored);
    expect(await ingestEvents([trip])).toMatchObject({ duplicates: 1, errors: 0 });
    expect(stored.save).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });
});
