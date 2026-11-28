import { ObjectId, type Db, type Document } from 'mongodb';

const REFERENCE_KINDS = ['trackerEntries', 'folders', 'interactions', 'reminderLogs', 'digestLogs'] as const;
type Kind = typeof REFERENCE_KINDS[number];
type Counts = Record<Kind, number>;
type EventCount = { _id: ObjectId; count: number };
type Pair = readonly [string, string];

export const MAX_REFERENCE_PAIRS = 200;
const READ_OPTIONS = { maxTimeMS: 30_000, allowDiskUse: false };
const groupByEvent = { $group: { _id: '$eventId', count: { $sum: 1 } } };

interface Impact {
  summary: Counts & {
    candidateEvents: number;
    pairsWithStoredReferences: number;
    pairsWithTrackerOverlap: number;
    ownersSavingBoth: number;
  };
  byEvent: Map<string, Counts>;
  pairOverlap: number[];
}

const zeroCounts = (): Counts => ({ trackerEntries: 0, folders: 0, interactions: 0, reminderLogs: 0, digestLogs: 0 });

export async function readDuplicateReferenceImpact(db: Db, pairs: readonly Pair[]): Promise<Impact> {
  if (pairs.length > MAX_REFERENCE_PAIRS) throw new Error('Reference audit exceeded 200 pairs. No partial counts were produced.');
  const byEvent = new Map([...new Set(pairs.flat())].map(id => [id, zeroCounts()]));
  const summary: Impact['summary'] = {
    ...zeroCounts(), candidateEvents: byEvent.size, pairsWithStoredReferences: 0, pairsWithTrackerOverlap: 0, ownersSavingBoth: 0,
  };
  const pairOverlap = pairs.map(() => 0);
  if (!pairs.length) return { summary, byEvent, pairOverlap };

  const eventIds = [...byEvent.keys()].map(id => new ObjectId(id));
  const match = { $match: { eventId: { $in: eventIds } } };
  const record = (kind: Kind, counts: EventCount[]) => {
    for (const { _id, count } of counts) {
      byEvent.get(_id.toHexString())![kind] = count;
      summary[kind] += count;
    }
  };

  // Group by owner inside MongoDB. Only aggregate counts and public event IDs leave the server.
  const pairIds = pairs.map(pair => pair.map(id => new ObjectId(id)));
  const countTrue = (expression: Document) => ({ $sum: { $cond: [expression, 1, 0] } });
  const perPair = Object.fromEntries(pairs.map((_, i) => [
    `p${i}`, countTrue({ $arrayElemAt: ['$matches', i] }),
  ]));
  const tracker = await db.collection('trackerentries').aggregate<{
    byEvent: EventCount[]; overlap: Array<Record<string, number>>;
  }>([match, { $facet: {
    byEvent: [groupByEvent],
    overlap: [
      { $match: { userId: { $type: 'string', $ne: '' } } },
      { $group: { _id: '$userId', saved: { $addToSet: '$eventId' } } },
      { $match: { 'saved.1': { $exists: true } } },
      { $project: { _id: 0, matches: { $map: {
        input: { $literal: pairIds }, as: 'pair', in: { $setIsSubset: ['$$pair', '$saved'] },
      } } } },
      { $group: { _id: null, owners: countTrue({ $anyElementTrue: ['$matches'] }), ...perPair } },
    ],
  } }], READ_OPTIONS).next();
  record('trackerEntries', tracker?.byEvent ?? []);
  const overlaps = tracker?.overlap[0];
  summary.ownersSavingBoth = overlaps?.owners ?? 0;
  pairs.forEach((_, i) => { pairOverlap[i] = overlaps?.[`p${i}`] ?? 0; });

  // Use a single candidate-scoped scan per collection. The deployed indexes can vary.
  for (const [kind, collection] of [
    ['folders', 'folders'], ['interactions', 'interactions'], ['reminderLogs', 'reminderlogs'],
  ] as const) {
    const counts = await db.collection(collection).aggregate<EventCount>([match, groupByEvent], READ_OPTIONS).toArray();
    record(kind, counts);
  }
  // A digest can contain either or both members of several pairs. Count each log once globally
  // and once per event present, even if its array repeats an ID.
  const digest = await db.collection('digestlogs').aggregate<{
    documents: Array<{ count: number }>; byEvent: EventCount[];
  }>([
    { $match: { eventIds: { $in: eventIds } } },
    { $facet: {
      documents: [{ $count: 'count' }],
      byEvent: [
        { $project: { eventId: { $setIntersection: ['$eventIds', { $literal: eventIds }] } } },
        { $unwind: '$eventId' }, groupByEvent,
      ],
    } },
  ], READ_OPTIONS).next();
  record('digestLogs', digest?.byEvent ?? []);
  summary.digestLogs = digest?.documents[0]?.count ?? 0;
  summary.pairsWithStoredReferences = pairs.filter(pair =>
    pair.some(id => REFERENCE_KINDS.some(kind => byEvent.get(id)![kind] > 0))
  ).length;
  summary.pairsWithTrackerOverlap = pairOverlap.filter(count => count > 0).length;
  return { byEvent, summary, pairOverlap };
}
