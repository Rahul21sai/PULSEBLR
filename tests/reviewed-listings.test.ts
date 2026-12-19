import { ObjectId } from 'mongodb';
import sift from 'sift';
import { describe, expect, it } from 'vitest';
import { listingReviewWrite, planListingReview, reviewScope, type ReviewRow } from '../lib/admin/listing-review';
import { reviewedListings, reviewedRejection } from '../lib/scrapers/core/reviewed-listings';

const reviewed = reviewedListings.flatMap(({ retired, preferred }) => preferred ? [retired, preferred] : [retired]);
const rows: ReviewRow[] = reviewed.map((row, i) => ({ ...row, _id: new ObjectId(), title: 'Session ' + i }));
const eligible = sift<Record<string, unknown>>(reviewScope);

describe('reviewed public occurrences', () => {
  it('rejects the four dead pages and two cross-posts even with tracking or URL slug changes', () => {
    const rejected = rows.map(row => reviewedRejection({ ...row, sourceUrl: row.sourceUrl + '?utm_campaign=list' }));
    expect(rejected.filter(reason => reason === 'unavailable')).toHaveLength(4);
    expect(rejected.filter(reason => reason === 'duplicate')).toHaveLength(2);
    expect(rejected.filter(reason => !reason)).toHaveLength(2);
    for (const { retired, preferred } of reviewedListings) {
      if (!preferred) continue;
      expect(reviewedRejection({ ...retired, startDateTime: preferred.startDateTime,
        sourceUrl: retired.sourceUrl.replace(/\/[^/]+-tickets-/, '/renamed-tickets-').replace(/india-2027/, 'new') }))
        .toBe('duplicate');
      expect(reviewedRejection({ ...retired, dateOnlyStart: true,
        startDateTime: new Date(+preferred.startDateTime + 3600000) })).toBe('duplicate');
      expect(reviewedRejection(preferred)).toBeUndefined();
    }
  });

  it('preserves later editions, other groups, similar URLs and distinct precise performances', () => {
    for (const row of rows) {
      expect(reviewedRejection({ ...row, startDateTime: new Date(+row.startDateTime + 86400000) })).toBeUndefined();
      expect(reviewedRejection({ ...row, dateOnlyStart: false, startDateTime: new Date(+row.startDateTime + 3600000) })).toBeUndefined();
      expect(reviewedRejection({ ...row, sourceUrl: row.sourceUrl.replace('https://', 'https://other.') })).toBeUndefined();
      expect(reviewedRejection({ ...row, source: 'manual' })).toBeUndefined();
    }
    expect(reviewedRejection({ ...rows[0], sourceUrl: rows[0].sourceUrl.replace('ai-performance', 'other') })).toBeUndefined();
  });

  it('keeps two unique preferred IDs, retires only the exact copies and is idempotent', () => {
    const plan = planListingReview(rows.filter(eligible));
    expect(plan.preferredCount).toBe(2);
    expect(plan.changes).toHaveLength(6);
    const targets = plan.changes.map(c => c.preferredId).filter(Boolean);
    const kept = rows.filter(r => !plan.changes.some(c => c.row === r));
    expect(targets).toEqual(kept.map(r => r._id));
    const after = rows.map(row => {
      const matches = plan.changes.map(listingReviewWrite).filter(write => sift<Record<string, unknown>>(write.filter)(row));
      if (!matches.length) return row;
      expect(matches).toHaveLength(1);
      const { update } = matches[0];
      return { ...row, ...update.$set, ...(update.$currentDate?.deletedAt ? { deletedAt: new Date() } : {}) };
    });
    expect(planListingReview(after.filter(eligible))).toEqual({ changes: [], preferredCount: 2 });
    expect(() => planListingReview([...rows, rows[0]])).toThrow(/Ambiguous/);
    expect(() => planListingReview(rows.filter(r => r !== kept[0]))).toThrow(/missing preferred/);
  });

  it('rechecks ownership, visibility, status and concurrent updates on the conditional write', () => {
    const change = planListingReview(rows).changes[0];
    const { row } = change;
    const writable = sift<Record<string, unknown>>(listingReviewWrite(change).filter);
    for (const patch of [{ source: 'manual' }, { createdByUserId: 'owner' }, { visibility: 'private' },
      { visibility: 'pending' }, { deletedAt: new Date() }, { supersededBy: new ObjectId() }]) {
      expect(eligible({ ...row, ...patch })).toBe(false);
      expect(writable({ ...row, ...patch })).toBe(false);
    }
    expect(writable({ ...row, updatedAt: new Date() })).toBe(false);
    expect(writable({ ...row, title: 'New title' })).toBe(false);
    expect(writable({ ...row, startDateTime: new Date(+row.startDateTime + 1) })).toBe(false);
  });
});
