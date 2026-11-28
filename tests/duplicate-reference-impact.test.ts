import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { MongoClient, ObjectId, type Db } from 'mongodb';
import { expect, it } from 'vitest';
import { readDuplicateReferenceImpact } from '../scripts/duplicate-reference-impact';

it('skips collection reads for an empty corpus and refuses oversized reports', async () => {
  const unusedDb = {} as Db;
  const empty = await readDuplicateReferenceImpact(unusedDb, []);
  expect(Object.values(empty.summary).every(value => value === 0)).toBe(true);
  await expect(readDuplicateReferenceImpact(unusedDb, Array(201).fill(['a', 'b']))).rejects.toThrow('200 pairs');
});

// Use only a loopback test instance and a fresh database. Run this case with a local mongod
// and PULSE_AUDIT_TEST_PORT set to its port.
it.skipIf(!process.env.PULSE_AUDIT_TEST_PORT)('counts overlapping pairs, shared digests and tracker owners once', async () => {
  const port = Number(process.env.PULSE_AUDIT_TEST_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid local MongoDB test port');
  const client = new MongoClient(`mongodb://127.0.0.1:${port}`, { serverSelectionTimeoutMS: 2000 });
  const db = client.db(`test_duplicate_audit_${randomUUID().replaceAll('-', '')}`);
  const [a, b, c, d, e, other] = Array.from({ length: 6 }, () => new ObjectId());
  try {
    await db.collection('trackerentries').insertMany([
      ...[a, b, c].map(eventId => ({ userId: 'one', eventId })),
      ...[a, c].map(eventId => ({ userId: 'two', eventId })),
      { userId: 'three', eventId: b }, { userId: 'three', eventId: other },
      { eventId: a }, { userId: null, eventId: b },
    ]);
    await db.collection('folders').insertMany([{ eventId: a }, { eventId: b, archivedAt: new Date() }]);
    await db.collection('interactions').insertMany([{ eventId: c }, { eventId: other }]);
    await db.collection('reminderlogs').insertMany([{ eventId: c, status: 'failed' }, { eventId: c, status: 'sent' }]);
    await db.collection('digestlogs').insertMany([
      { eventIds: [a, b, b, c] }, { eventIds: [a, other] }, { eventIds: [other] }, {},
    ]);
    const pairs = [[a, b], [a, c], [b, c], [d, e]].map(([x, y]) => [String(x), String(y)] as const);
    const impact = await readDuplicateReferenceImpact(db, pairs);
    expect(impact.summary).toEqual({
      candidateEvents: 5, pairsWithStoredReferences: 3, pairsWithTrackerOverlap: 3, ownersSavingBoth: 2,
      trackerEntries: 8, folders: 2, interactions: 1, reminderLogs: 2, digestLogs: 2,
    });
    expect(impact.pairOverlap).toEqual([1, 2, 1, 0]);
    expect(impact.byEvent.get(String(a))?.digestLogs).toBe(2);
    expect(impact.byEvent.get(String(b))?.digestLogs).toBe(1);
    expect(impact.byEvent.get(String(e))?.trackerEntries).toBe(0);

    // Exercise the production workflow command. Its JSON must exclude event IDs, titles,
    // owner identities and source links, even when counts are non-zero.
    const title = 'Private fixture title for the summary check';
    const startDateTime = new Date(Date.now() + 86_400_000);
    await db.collection('events').insertMany([
      { _id: a, title, startDateTime, source: 'meetup', sourceUrl: 'https://example.com/a' },
      { _id: c, title, startDateTime, source: 'lu.ma', sourceUrl: 'https://example.com/c' },
    ]);
    const summary = execFileSync(process.execPath, ['--import=tsx', 'scripts/diag-event-duplicates.ts', '--summary'], {
      encoding: 'utf8', env: { ...process.env, MONGODB_URI: `mongodb://127.0.0.1:${port}/${db.databaseName}` },
    });
    expect(Object.keys(JSON.parse(summary)).sort()).toEqual(['candidatePairs', 'observedAt', 'records', 'referenceImpact', 'scope']);
    expect(JSON.parse(summary).referenceImpact).toEqual({
      candidateEvents: 2, pairsWithStoredReferences: 1, pairsWithTrackerOverlap: 1, ownersSavingBoth: 2,
      trackerEntries: 5, folders: 1, interactions: 1, reminderLogs: 2, digestLogs: 2,
    });
    expect(summary).not.toContain(String(a));
    expect(summary).not.toContain(title);
  } finally {
    await db.dropDatabase();
    await client.close();
  }
});
