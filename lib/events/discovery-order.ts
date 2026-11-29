/** Small, bounded ranking bonuses for provenance we can verify, never a name in a title or bio. */
export function discoveryRankExpr() {
  const publicListing = {
    $or: [{ $eq: [{ $type: '$visibility' }, 'missing'] }, { $eq: ['$visibility', 'public'] }],
  };
  const reviewedId = (field: string) => ({
    $regexMatch: {
      input: { $convert: { input: '$' + field, to: 'string', onError: '', onNull: '' } },
      regex: '^reviewed:[a-z0-9]+(-[a-z0-9]+)*$',
    },
  });
  const isReviewed = {
    // Only validated organizer intake writes reviewed IDs. The binding can survive when a
    // second platform becomes the canonical source; a provider ID in another source cannot qualify.
    $or: [reviewedId('reviewedEditionId'), {
      $and: [{ $eq: ['$source', 'company'] }, reviewedId('sourceEventId')],
    }],
  };
  return {
    $add: [
      { $ifNull: ['$connectionScore', 20] },
      { $cond: [{ $and: [publicListing, { $eq: ['$source', 'manual'] }] }, 12, 0] },
      { $cond: [{ $and: [publicListing, isReviewed] }, 8, 0] },
    ],
  };
}

export const discoverySort = { discoveryRank: -1, startDateTime: 1, _id: 1 } as const;
