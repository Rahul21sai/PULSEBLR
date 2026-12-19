import type { ObjectId, UpdateFilter } from 'mongodb';
import { reviewedListings, sameReviewedListing } from '../scrapers/core/reviewed-listings';
import { scrapedPublicOnly, type PublishedListing } from './event-date-audit';

export type ReviewRow = PublishedListing & { _id: ObjectId; updatedAt?: Date; deletedAt?: Date | null; supersededBy?: ObjectId | null };

export const reviewScope = {
  ...scrapedPublicOnly,
  startDateTime: { $in: reviewedListings.flatMap(({ retired, preferred }) =>
    preferred ? [retired.startDateTime, preferred.startDateTime] : [retired.startDateTime]) },
};

export function planListingReview(active: ReviewRow[]) {
  const changes: { row: ReviewRow; preferredId?: ObjectId }[] = [];
  let preferredCount = 0;
  for (const { retired, preferred } of reviewedListings) {
    const copies = active.filter(row => sameReviewedListing(row, retired));
    const keep = preferred && active.filter(row => sameReviewedListing(row, preferred));
    if (copies.length > 1 || (keep && keep.length !== 1)) {
      throw new Error('Ambiguous listing or missing preferred event. Recheck sources before applying.');
    }
    if (keep) preferredCount++;
    // Previously retired rows no longer match the active public scope.
    if (copies.length) changes.push({ row: copies[0], preferredId: keep?.[0]._id });
  }
  return { changes, preferredCount };
}

export function listingReviewWrite({ row, preferredId }: ReturnType<typeof planListingReview>['changes'][number]) {
  // Repeat visibility/ownership and original values in the write. Never touch trackers or member submissions.
  const filter = {
    ...scrapedPublicOnly, _id: row._id, title: row.title, source: row.source,
    sourceUrl: row.sourceUrl, startDateTime: row.startDateTime,
    updatedAt: row.updatedAt ?? { $exists: false },
  };
  const update: UpdateFilter<ReviewRow> = preferredId
    ? { $set: { supersededBy: preferredId }, $currentDate: { updatedAt: true } }
    : { $currentDate: { deletedAt: true, updatedAt: true } };
  return { filter, update } as const;
}
