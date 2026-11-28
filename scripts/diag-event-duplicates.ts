// Read-only. Use --public-feed for the deployed anonymous API, or pass MONGODB_URI
// to audit the active scraped corpus directly. The native driver never builds indexes.
import './load-env';
import { MongoClient } from 'mongodb';
import { PRODUCTION_ORIGIN } from '../lib/mobile-release-contract';
import { isNearTwin, NEAR_TWIN_QUERY_WINDOW_MS, type MatchSighting } from '../lib/scrapers/core/event-match';

type Row = MatchSighting & { _id: string };

async function readPublicFeed(): Promise<Row[]> {
  const rows = new Map<string, Row>();
  let page = 1;
  let pages: number;
  let total: number;
  do {
    const url = new URL('/api/events', PRODUCTION_ORIGIN);
    url.searchParams.set('limit', '100');
    url.searchParams.set('page', String(page));
    const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`Public feed returned HTTP ${response.status} on page ${page}`);
    const result = await response.json() as {
      events: Array<Omit<Row, 'startDateTime'> & { startDateTime: string }>;
      pagination: { page: number; pages: number; total: number };
    };
    if (result.pagination.page !== page) throw new Error('Public feed pagination changed during audit');
    ({ pages, total } = result.pagination);
    for (const row of result.events) {
      rows.set(row._id, { ...row, startDateTime: new Date(row.startDateTime) });
    }
    page++;
  } while (page <= pages);
  if (rows.size !== total) throw new Error('Public feed changed during audit. Re-run for a complete sample.');
  return [...rows.values()];
}

async function readDatabase(): Promise<Row[]> {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Set MONGODB_URI for the database audit, or pass --public-feed.');
  const db = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
  try {
    const now = new Date();
    const docs = await db.db().collection<MatchSighting>('events').find({
      source: { $ne: 'manual' }, createdByUserId: { $exists: false }, deletedAt: null,
      $and: [
        { $or: [{ visibility: 'public' }, { visibility: { $exists: false } }] },
        { $or: [{ startDateTime: { $gte: now } }, { endDateTime: { $gte: now } }] },
      ],
    }, { projection: { title: 1, startDateTime: 1, source: 1, city: 1, venue: 1, sourceUrl: 1, sourceEventId: 1 } }).toArray();
    return docs.map(d => ({ ...d, _id: String(d._id) }));
  } finally {
    await db.close();
  }
}

async function main() {
  const publicFeed = process.argv.includes('--public-feed');
  const rows = publicFeed ? await readPublicFeed() : await readDatabase();
  rows.sort((a, b) => +a.startDateTime - +b.startDateTime);
  const pairs: Array<{ first: Row; second: Row }> = [];
  const describe = (row: Row) => ({ id: row._id, title: row.title, start: row.startDateTime, source: row.source, venue: row.venue });
  for (let i = 0; i < rows.length; i++) {
    const first = rows[i];
    for (let j = i + 1; j < rows.length; j++) {
      const second = rows[j];
      if (+second.startDateTime - +first.startDateTime > NEAR_TWIN_QUERY_WINDOW_MS) break;
      if (isNearTwin(first, second)) pairs.push({ first, second });
    }
  }
  console.log(JSON.stringify({
    scope: publicFeed ? 'public feed' : 'active scraped public and legacy events',
    observedAt: new Date(), records: rows.length, candidatePairs: pairs.length,
    ...(process.argv.includes('--summary') ? {} : {
      pairs: pairs.map(({ first, second }) => [describe(first), describe(second)]),
    }),
  }, null, 2));
}

main().catch(error => {
  // Automated runs publish counts only. A driver error may name internal hosts.
  console.error(process.argv.includes('--summary') ? 'Unable to complete the read-only audit.'
    : error instanceof Error ? error.message : 'Audit failed.');
  process.exitCode = 1;
});
