import { describe, expect, it } from 'vitest';
import { mayAppendPersonKey, sourceAwareAliasKeys } from '../lib/people/identity-resolution';
import { personUpsertSpec } from '../lib/people/service';

const id = 'cp_AbCdEfGhIjKlMnOpQrSt_9';

describe('recognised profiles never acquire weak name aliases', () => {
  it('drops retained names when a prior name-to-LinkedIn person gains a source claim', () => {
    expect(sourceAwareAliasKeys(['nm:old name', 'li:asha', `card:${id}`])).toEqual(['li:asha', `card:${id}`]);
  });

  it('does not add a new name alias while editing an already-owned legacy capture', () => {
    expect(mayAppendPersonKey({ sourceProfileId: id, contactKeys: ['li:asha'] }, 'nm:new name')).toBe(false);
    expect(mayAppendPersonKey({ contactKeys: [`card:${id}`] }, 'nm:new name')).toBe(false);
    expect(mayAppendPersonKey({ contactKeys: ['li:asha'] }, 'nm:new name')).toBe(true);
    expect(mayAppendPersonKey({ sourceProfileId: id }, 'li:new-channel')).toBe(true);
  });

  it('guards the final name upsert against source-backed rows and merged name tombstones', () => {
    expect(personUpsertSpec('recipient', 'nm:asha').filter).toEqual({
      userId: 'recipient', contactKeys: 'nm:asha', sourceProfileId: { $exists: false }, mergedInto: null,
      $nor: [{ contactKeys: /^card:cp_[A-Za-z0-9_-]{22}$/ }],
    });
  });
});
