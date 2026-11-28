import { describe, expect, it } from 'vitest';
import { contactEventCount, contactEventIdentityKey, indexContactEventCounts, repeatContactFilter } from '../lib/contacts/event-counts';

describe('canonical contact event counts', () => {
  it('uses one namespace for attached people and legacy source-less records', () => {
    expect(contactEventIdentityKey({ personId: 'human', contactKey: 'li:asha' })).toBe('person:human');
    expect(contactEventIdentityKey({ contactKey: 'li:asha' })).toBe('key:li:asha');
  });

  it('bridges an old LinkedIn primary and a new card primary belonging to one person', () => {
    const counts = indexContactEventCounts([{ identityKey: 'person:human', primaryKeys: ['li:asha', 'card:cp_AbCdEfGhIjKlMnOpQrSt_9'], count: 2 }]);
    expect(counts.get('li:asha')).toBe(2);
    expect(counts.get('card:cp_AbCdEfGhIjKlMnOpQrSt_9')).toBe(2);
    expect(contactEventCount(counts, { personId: 'human', contactKey: 'li:asha' })).toBe(2);
  });

  it('does not assign an ambiguous primary key one person event count', () => {
    const counts = indexContactEventCounts([
      { identityKey: 'person:first', primaryKeys: ['li:shared'], count: 3 },
      { identityKey: 'person:second', primaryKeys: ['li:shared'], count: 1 },
    ]);
    expect(counts.has('li:shared')).toBe(false);
    expect(contactEventCount(counts, { personId: 'first', contactKey: 'li:shared' })).toBe(3);
    expect(contactEventCount(counts, { personId: 'second', contactKey: 'li:shared' })).toBe(1);
  });

  it('filters repeats by canonical person or missing-person legacy key before pagination', () => {
    expect(repeatContactFilter(new Map([['person:human', 2], ['key:em:older@example.com', 2], ['person:once', 1], ['li:ambiguous', 7]]))).toEqual({
      $or: [{ personId: { $in: ['human'] } }, { personId: null, contactKey: { $in: ['em:older@example.com'] } }],
    });
    expect(repeatContactFilter(new Map())).toEqual({ _id: { $in: [] } });
  });
});
