import { describe, expect, it } from 'vitest';
import { mergeAddedKeys, sharedKeyConflictIsReviewable, unmergeContactFilter } from '../lib/people/identity-resolution';

const id = 'cp_AbCdEfGhIjKlMnOpQrSt_9';
const key = `card:${id}`;

describe('source-aware merge bookkeeping', () => {
  it('rolls back only added keys and preserves a winner shared LinkedIn alias', () => {
    expect(mergeAddedKeys(['li:shared', 'nm:older'], [key, 'li:shared'])).toEqual([key]);
  });

  it('returns original captures, source captures and only unambiguous later legacy keys', () => {
    expect(unmergeContactFilter('owner', 'winner', [key, 'li:shared', 'em:loser@example.com'], ['original'], [key, 'em:loser@example.com'])).toEqual({
      userId: 'owner', personId: 'winner', $or: [
        { _id: { $in: ['original'] } },
        { sourceProfileId: { $in: [id] } },
        { contactKey: { $in: [key] } },
        { sourceProfileId: null, contactKey: { $in: ['em:loser@example.com'] } },
      ],
    });
  });

  it('retains the legacy unmerge contract when no source-aware provenance exists', () => {
    expect(unmergeContactFilter('owner', 'winner', ['li:older'])).toEqual({ userId: 'owner', personId: 'winner', contactKey: { $in: ['li:older'] } });
  });
});

describe('reviewable shared aliases', () => {
  const source = { id: 'source', sourceProfileId: id, contactKeys: [key, 'li:shared'] };
  const legacy = { id: 'legacy', contactKeys: ['li:shared'] };
  it('allows a strong alias review between one source profile and an unclaimed legacy person', () => {
    expect(sharedKeyConflictIsReviewable('li:shared', [source, legacy])).toBe(true);
  });
  it('keeps duplicate source profile keys as corruption even when one row is unclaimed', () => {
    expect(sharedKeyConflictIsReviewable(key, [source, { ...legacy, contactKeys: [key] }])).toBe(false);
  });
  it('does not hide older name or legacy-only duplicate key corruption', () => {
    expect(sharedKeyConflictIsReviewable('nm:shared', [source, legacy])).toBe(false);
    expect(sharedKeyConflictIsReviewable('li:shared', [legacy, { ...legacy, id: 'legacy2' }])).toBe(false);
  });
});
