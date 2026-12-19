// Read-only. Use --public-feed for the deployed anonymous API, or pass MONGODB_URI
// to audit the active scraped corpus directly. The native driver never builds indexes.
import './load-env';
import { MongoClient, type Db } from 'mongodb';
import { MAX_REFERENCE_PAIRS, readDuplicateReferenceImpact } from './duplicate-reference-impact';
import { PRODUCTION_ORIGIN } from '../lib/mobile-release-contract';
import { findDuplicateCandidates } from '../lib/admin/duplicate-audit';
import type { MatchSighting } from '../lib/scrapers/core/event-match';

const MAX_EVENTS = 5_000;
const PAGE_SIZE = 100;

type Row = MatchSighting & { _id: string };

async function readPublicFeed(): Promise<Row[]> {
  const rows = new Map<string, Row>();
  let page = 1;
  let pages: number;
  let total: number;
  do {
    const url = new URL('/api/events', PRODUCTION_ORIGIN);
    url.searchParams.set('limit', String(PAGE_SIZE));
    url.searchParams.set('page', String(page));
    const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`Public feed returned HTTP ${response.status} on page ${page}`);
    const result = await response.json() as {
      events: Array<Omit<Row, 'startDateTime'> & { startDateTime: string }>;
      pagination: { page: number; pages: number; total: number };
    };
    if (result.pagination.page !== page) throw new Error('Public feed pagination changed during audit');
    ({ pages, total } = result.pagination);
    if (total > MAX_EVENTS || pages > Math.ceil(MAX_EVENTS / PAGE_SIZE)) throw new Error('Public audit limit exceeded.');
    for (const row of result.events) {
      rows.set(row._id, { ...row, startDateTime: new Date(row.startDateTime) });
    }
    page++;
  } while (page <= pages);
  if (rows.size !== total) throw new Error('Public feed changed during audit. Re-run for a complete sample.');
  return [...rows.values()];
}

async function readDatabase(db: Db): Promise<Row[]> {
  const now = new Date();
  const docs = await db.collection<MatchSighting>('events').find({
    source: { $ne: 'manual' }, createdByUserId: { $exists: false }, deletedAt: null, supersededBy: null,
    $and: [
      { $or: [{ visibility: 'public' }, { visibility: { $exists: false } }] },
      { $or: [{ startDateTime: { $gte: now } }, { endDateTime: { $gte: now } }] },
    ],
  }, { maxTimeMS: 30_000, projection: { title: 1, description: 1, startDateTime: 1, dateOnlyStart: 1, source: 1, city: 1, venue: 1, sourceUrl: 1, sourceEventId: 1 } }).limit(MAX_EVENTS + 1).toArray();
  if (docs.length > MAX_EVENTS) throw new Error('Database audit exceeded 5,000 active events. No partial counts were produced.');
  return docs.map(d => ({ ...d, _id: String(d._id) }));
}

async function main() {
  const publicFeed = process.argv.includes('--public-feed');
  const uri = process.env.MONGODB_URI;
  if (!publicFeed && !uri) throw new Error('Set MONGODB_URI for the database audit, or pass --public-feed.');
  const client = !publicFeed && uri ? new MongoClient(uri, { serverSelectionTimeoutMS: 5000 }) : null;
  try {
    const db = client?.db();
    const rows = db ? await readDatabase(db) : await readPublicFeed();
    const pairs = findDuplicateCandidates(rows, MAX_REFERENCE_PAIRS);
    const impact = db ? await readDuplicateReferenceImpact(db, pairs.map(([a, b]) => [a._id, b._id])) : null;
    const describe = (row: Row) => ({
      id: row._id, title: row.title, start: row.startDateTime,
      source: row.source, sourceUrl: row.sourceUrl, venue: row.venue,
      ...(impact && { references: impact.byEvent.get(row._id) }),
    });
    console.log(JSON.stringify({
      scope: publicFeed ? 'public feed' : 'active scraped public and legacy events',
      observedAt: new Date(), records: rows.length, candidatePairs: pairs.length,
      referenceImpact: impact?.summary ?? 'unavailable in public feed mode',
      ...(process.argv.includes('--summary') ? {} : {
        pairs: pairs.map(([first, second]) => [describe(first), describe(second)]),
        ...(impact && { trackerOverlapByPair: pairs.map(([a, b], i) => ({
          events: [a._id, b._id], ownersSavingBoth: impact.pairOverlap[i],
        })) }),
      }),
    }, null, 2));
  } finally {
    await client?.close();
  }
}

main().catch(error => {
  // Automated runs publish counts only. A driver error may name internal hosts.
  console.error(process.argv.includes('--summary') ? 'Unable to complete the read-only audit.'
    : error instanceof Error ? error.message : 'Audit failed.');
  process.exitCode = 1;
});
