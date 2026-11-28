import { describe, expect, it } from 'vitest';
import { buildPersonRecallFilter } from '@/lib/people/query';
import { deriveRecallMemberships, recallFacetBuckets } from '@/lib/people/recall';

const UID = 'recall-owner';
const EVENT = '68b5f0c1a2b3c4d5e6f70819';
const FOLDER = '68b5f0c1a2b3c4d5e6f7081a';
const ASHA = '68b5f0c1a2b3c4d5e6f7081b';
const RAVI = '68b5f0c1a2b3c4d5e6f7081c';

describe('person recall filter composition', () => {
  it('keeps the live owner scope even when a server caller requests merged rows', () => {
    expect(buildPersonRecallFilter(UID, { includeMerged: true }, {})).toEqual({
      userId: UID,
      mergedInto: null,
    });
  });

  it('intersects event and folder candidates instead of letting either context overwrite the other', () => {
    expect(buildPersonRecallFilter(UID, { eventId: EVENT, folderId: FOLDER }, {
      eventPersonIds: [ASHA, RAVI],
      folderPersonIds: [RAVI],
    })).toEqual({
      userId: UID,
      mergedInto: null,
      $and: [{ _id: { $in: [ASHA, RAVI] } }, { _id: { $in: [RAVI] } }],
    });
  });

  it('an empty or unresolved context is an explicit no-match constraint', () => {
    for (const candidates of [{}, { eventPersonIds: [] }]) {
      expect(buildPersonRecallFilter(UID, { eventId: EVENT }, candidates)).toMatchObject({
        $and: [{ _id: { $in: [] } }],
      });
    }
  });

  it('a note match extends text recall without bypassing identity, company, tag or context constraints', () => {
    const filter = buildPersonRecallFilter(UID, {
      q: 'Kafka (streams)', company: 'Razorpay', tag: 'backend', eventId: EVENT,
      targetOnly: true, repeatOnly: true, followUpDue: true,
    }, { eventPersonIds: [ASHA], notePersonIds: [RAVI] });
    expect(filter).toMatchObject({
      userId: UID, mergedInto: null, companies: 'Razorpay', tags: 'backend',
      isTargetCompany: true, eventCount: { $gte: 2 }, nextActionAt: { $ne: null },
      $and: [{ _id: { $in: [ASHA] } }],
    });
    const clauses = filter.$or as Record<string, unknown>[];
    expect(clauses.at(-1)).toEqual({ _id: { $in: [RAVI] } });
    const rx = clauses[0].displayName as RegExp;
    expect(rx.test('Kafka (streams) engineer')).toBe(true);
    expect(rx.test('Kafka streams engineer')).toBe(false);
  });

  it('zero note candidates still allow a person-field match', () => {
    const filter = buildPersonRecallFilter(UID, { q: 'asha' }, { notePersonIds: [] });
    const clauses = filter.$or as Record<string, unknown>[];
    expect(clauses).toHaveLength(4);
    expect((clauses[0].displayName as RegExp).test('Asha Rao')).toBe(true);
    expect(filter._id).toBeUndefined();
  });

  it('blank text ignores note candidates rather than narrowing an unfiltered list', () => {
    expect(buildPersonRecallFilter(UID, { q: '  ' }, { notePersonIds: [ASHA] })).toEqual({
      userId: UID, mergedInto: null,
    });
  });

  it('rejects malformed context ids for direct callers as well as URL parsing', () => {
    expect(() => buildPersonRecallFilter(UID, { folderId: 'bad' }, {})).toThrow();
    expect(() => buildPersonRecallFilter(UID, { eventId: 'bad' }, {})).toThrow();
  });
});

describe('recall memberships and facet counts', () => {
  const SECOND_FOLDER = '68b5f0c1a2b3c4d5e6f7081d';
  const EMPTY_FOLDER = '68b5f0c1a2b3c4d5e6f7081e';
  const OTHER_EVENT = '68b5f0c1a2b3c4d5e6f7081f';
  const folders = [
    { _id: FOLDER, userId: UID, name: 'Kafka meetup', eventId: EVENT },
    { _id: SECOND_FOLDER, userId: UID, name: 'Another room', eventId: EVENT },
    { _id: EMPTY_FOLDER, userId: UID, name: 'Next event', eventId: OTHER_EVENT },
  ];

  it('unions the interaction spine with linked-folder captures, counting each human once per event', () => {
    const result = deriveRecallMemberships(UID, folders, [
      { userId: UID, folderId: FOLDER, personId: ASHA },
      { userId: UID, folderId: SECOND_FOLDER, personId: ASHA },
      { userId: UID, folderId: SECOND_FOLDER, personId: RAVI },
    ], [
      { userId: UID, eventId: EVENT, personId: ASHA },
      { userId: UID, eventId: OTHER_EVENT, personId: RAVI },
    ], [], undefined);
    expect([...result.eventPeople.get(EVENT)!].sort()).toEqual([ASHA, RAVI]);
    expect([...result.eventPeople.get(OTHER_EVENT)!]).toEqual([RAVI]);
    expect([...result.folderPeople.get(FOLDER)!]).toEqual([ASHA]);
  });

  it('keeps note recall private and resolves an unattached legacy capture only through a unique live owned key', () => {
    const result = deriveRecallMemberships(UID, folders, [
      { userId: UID, folderId: FOLDER, contactKey: 'li:asha', note: 'Kafka (streams)' },
      { userId: 'other', folderId: FOLDER, personId: RAVI, note: 'Kafka (streams)' },
      { userId: UID, folderId: FOLDER, contactKey: 'li:merged', note: 'Kafka (streams)' },
    ], [
      { userId: UID, personId: RAVI, note: 'Kafka (streams)' },
      { userId: 'other', personId: ASHA, eventId: OTHER_EVENT, note: 'Kafka (streams)' },
    ], [
      { _id: ASHA, userId: UID, contactKeys: ['li:asha'], mergedInto: null },
      { _id: RAVI, userId: 'other', contactKeys: ['li:asha'] },
      { _id: RAVI, userId: UID, contactKeys: ['li:merged'], mergedInto: ASHA },
    ], /Kafka \(streams\)/i);
    expect([...result.notePeople].sort()).toEqual([ASHA, RAVI]);
    expect([...result.folderPeople.get(FOLDER)!]).toEqual([ASHA]);
    expect(result.eventPeople.get(OTHER_EVENT)).toBeUndefined();
  });

  it('does not guess which live person owns an ambiguous legacy contact key', () => {
    const result = deriveRecallMemberships(UID, folders, [
      { userId: UID, folderId: FOLDER, contactKey: 'nm:rahul', note: 'Kafka' },
    ], [], [
      { _id: ASHA, userId: UID, contactKeys: ['nm:rahul'] },
      { _id: RAVI, userId: UID, contactKeys: ['nm:rahul'] },
    ], /Kafka/i);
    expect([...result.notePeople]).toEqual([]);
    expect(result.folderPeople.size).toBe(0);
  });

  it('keeps empty owned folders, dedupes linked events, and counts against each independently eligible person set', () => {
    const result = deriveRecallMemberships(UID, folders, [
      { userId: UID, folderId: FOLDER, personId: ASHA },
      { userId: UID, folderId: SECOND_FOLDER, personId: ASHA },
      { userId: UID, folderId: SECOND_FOLDER, personId: RAVI },
    ], [], [], undefined);
    const buckets = recallFacetBuckets(result, new Map([[EVENT, 'Kafka Bengaluru']]),
      new Set([RAVI]), new Set([ASHA]));
    expect(buckets.folders.find(f => f.folderId === FOLDER)).toEqual({
      folderId: FOLDER, name: 'Kafka meetup', eventId: EVENT, eventTitle: 'Kafka Bengaluru', count: 0,
    });
    expect(buckets.folders.find(f => f.folderId === SECOND_FOLDER)?.count).toBe(1);
    expect(buckets.folders.find(f => f.folderId === EMPTY_FOLDER)).toMatchObject({
      eventId: OTHER_EVENT, eventTitle: null, count: 0,
    });
    expect(buckets.events).toEqual([
      { eventId: EVENT, title: 'Kafka Bengaluru', count: 1 },
      { eventId: OTHER_EVENT, title: 'Next event', count: 0 },
    ]);
  });
});
