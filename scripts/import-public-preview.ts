import './load-env';
import { MongoClient, ObjectId, type Collection, type Document } from 'mongodb';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { spawn } from 'node:child_process';
import { buildEventFilter, buildSort, FEED_FIELDS, publicEventScope } from '../lib/events/query';
import { EVENT_SOURCES } from '../lib/models/Event';

const TARGET_DATABASE = 'pulseblr_hobnob_20261027';
const SOURCE_ENV = resolve(process.env.PULSEBLR_SOURCE_ENV || 'C:/Users/NagaSaiRahulVudumula/Desktop/pulseblr/.env.local');
const REPORT_PATH = resolve('docs/verification/combined-workspace/data-provenance.json');
const APPLY = process.argv.includes('--apply');
const BASE = process.env.PULSEBLR_BASE_URL || 'http://localhost:3207';
const SCRAPED_SOURCES = EVENT_SOURCES.filter(source => source !== 'manual');
const IMPORT_FIELDS = [...new Set<string>([
  ...FEED_FIELDS, 'description', 'address', 'timezone', 'sourceEventId', 'dedupHash',
  'clusterKey', 'lastSeenAt', 'updatedAt', 'agenda', 'speakers',
])];
const projection = Object.fromEntries(['_id', ...IMPORT_FIELDS].map(field => [field, 1]));
type ReadOnlyEvents = Pick<Collection<Document>, 'find' | 'aggregate' | 'countDocuments'>;

function required(value: string | undefined, label: string): string {
  if (!value) throw new Error(`Missing ${label}`);
  return value;
}

async function sourceURI(): Promise<string> {
  const contents = await readFile(SOURCE_ENV, 'utf8');
  for (const line of contents.split(/\r?\n/)) {
    const match = line.match(/^([^#=]+)=(.*)$/);
    if (match?.[1].trim() === 'MONGODB_URI') return match[2].trim().replace(/^["']|["']$/g, '');
  }
  throw new Error('Source environment has no MONGODB_URI');
}

function identity(uri: string) {
  let url: URL;
  try { url = new URL(uri); } catch { throw new Error('Invalid database URI'); }
  const database = decodeURIComponent(url.pathname.slice(1));
  if (!['mongodb:', 'mongodb+srv:'].includes(url.protocol) || !database || database.includes('/')) {
    throw new Error('Database URI requires an explicit database name');
  }
  if (url.searchParams.has('dbName')) throw new Error('Database URI must not override its database name');
  return { database, host: url.host.toLowerCase() };
}

function verifyServer(): Promise<void> {
  return new Promise((accept, reject) => {
    const child = spawn(process.execPath, [resolve('node_modules/tsx/dist/cli.mjs'),
      resolve('scripts/diag-hobnob-people.ts'), '--verify-server-only'], {
      cwd: process.cwd(), env: { ...process.env, PULSEBLR_BASE_URL: BASE }, stdio: 'inherit', windowsHide: true,
    });
    child.once('error', () => reject(new Error('Unable to run the isolated server canary')));
    child.once('exit', code => code === 0 ? accept() : reject(new Error('Isolated server canary failed')));
  });
}

function publicDocument(row: Document): Document {
  if (!(row._id instanceof ObjectId) || typeof row.dedupHash !== 'string' || !row.dedupHash ||
    typeof row.title !== 'string' || !(row.startDateTime instanceof Date)) {
    throw new Error('An eligible public event has an invalid required field');
  }
  const selected: Document = { _id: row._id };
  for (const field of IMPORT_FIELDS) {
    const value: unknown = row[field];
    if (value === undefined) continue;
    if (field === 'agenda' || field === 'speakers') {
      if (!Array.isArray(value)) throw new Error('Unexpected public event detail shape');
      const keys = field === 'agenda'
        ? ['startsAt', 'title', 'speakerName', 'speakerCompany']
        : ['name', 'title', 'company', 'linkedin'];
      selected[field] = value.map(item => Object.fromEntries(keys.flatMap(key => {
        const detail: unknown = item?.[key];
        return typeof detail === 'string' || detail instanceof Date ? [[key, detail]] : [];
      })));
    } else if (value === null || value instanceof Date || ['string', 'number', 'boolean'].includes(typeof value)) {
      selected[field] = value;
    } else if (Array.isArray(value) && value.every(item => typeof item === 'string')) {
      selected[field] = value;
    } else {
      throw new Error('Unexpected public event field shape');
    }
  }
  for (const field of ['sourceUrl', 'applyLink', 'onlineLink', 'imageUrl', 'hostAvatarUrl']) {
    const value: unknown = selected[field];
    if (typeof value !== 'string' || !value) continue;
    let url: URL;
    try { url = new URL(value); } catch { delete selected[field]; continue; }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) delete selected[field];
  }
  return selected;
}

async function dateRange(events: ReadOnlyEvents, filter: Document) {
  const [range] = await events.aggregate([
    { $match: filter },
    { $group: { _id: null, earliestStart: { $min: '$startDateTime' }, latestStart: { $max: '$startDateTime' },
      latestEnd: { $max: '$endDateTime' }, mostRecentSighting: { $max: '$lastSeenAt' } } },
    { $project: { _id: 0 } },
  ]).toArray();
  return range ?? null;
}

async function main() {
  const origin = new URL(BASE);
  if (origin.protocol !== 'http:' || origin.hostname !== 'localhost' || origin.username || origin.password || origin.pathname !== '/') {
    throw new Error('Preview importer requires an HTTP localhost origin');
  }
  const targetURI = required(process.env.MONGODB_URI, 'isolated target MONGODB_URI');
  const source = await sourceURI();
  const targetIdentity = identity(targetURI);
  const sourceIdentity = identity(source);
  if (targetIdentity.database !== TARGET_DATABASE || !/^pulseblr_hobnob_/.test(targetIdentity.database)) {
    throw new Error('Refusing a target outside the exact approved preview database');
  }
  if (sourceIdentity.database === targetIdentity.database || source === targetURI) {
    throw new Error('Source and preview databases must be different');
  }
  console.log(`Public preview ${APPLY ? 'import' : 'dry-run'}: ${sourceIdentity.database} -> ${TARGET_DATABASE}`);
  if (APPLY) await verifyServer();

  const sourceClient = new MongoClient(source, { appName: 'pulseblr-public-preview-read-only',
    monitorCommands: true, serverSelectionTimeoutMS: 20_000, maxPoolSize: 2 });
  const targetClient = new MongoClient(targetURI, { appName: 'pulseblr-public-preview-target',
    serverSelectionTimeoutMS: 20_000, maxPoolSize: 2 });
  const sourceCommands = new Set<string>();
  sourceClient.on('commandStarted', event => sourceCommands.add(event.commandName));
  try {
    await Promise.all([sourceClient.connect(), targetClient.connect()]);
    const sourceDB = sourceClient.db(sourceIdentity.database);
    const targetDB = targetClient.db(TARGET_DATABASE);
    if (sourceDB.databaseName === targetDB.databaseName || targetDB.databaseName !== TARGET_DATABASE) {
      throw new Error('Connected database guard failed');
    }
    const sourceEvents: ReadOnlyEvents = sourceDB.collection('events');
    const targetEvents = targetDB.collection('events');
    const scraped = { $and: [publicEventScope(null), { createdByUserId: { $exists: false } },
      { source: { $in: SCRAPED_SOURCES } }] };
    const tech = { $and: [scraped, buildEventFilter({ techOnly: true, includePast: true }, null)] };
    const upcoming = { $and: [scraped, buildEventFilter({ techOnly: true, includeOngoing: true }, null)] };
    const [totalEvents, publicScraped, publicScrapedTech, eligible, allTechRange, upcomingRange, bySource, targetBefore, rows] = await Promise.all([
      sourceEvents.countDocuments({}), sourceEvents.countDocuments(scraped), sourceEvents.countDocuments(tech),
      sourceEvents.countDocuments(upcoming), dateRange(sourceEvents, tech), dateRange(sourceEvents, upcoming),
      sourceEvents.aggregate([{ $match: upcoming }, { $group: { _id: '$source', count: { $sum: 1 } } },
        { $sort: { count: -1, _id: 1 } }]).toArray(), targetEvents.countDocuments({}),
      sourceEvents.find(upcoming, { projection }).sort(buildSort('connections', false)).toArray(),
    ]);
    const documents = rows.map(publicDocument);
    const readCommands = new Set(['aggregate', 'find', 'getMore', 'killCursors']);
    if ([...sourceCommands].some(command => !readCommands.has(command))) {
      throw new Error('Source used an unexpected command');
    }
    console.log(`Eligible public scraped tech events: ${eligible}; source document boundary validated.`);
    let inserted = 0, skippedExistingId = 0, skippedExistingHash = 0, skippedConcurrentCollision = 0;
    const insertedIds: ObjectId[] = [];
    const ids = documents.map(row => row._id);
    const hashes = documents.map(row => row.dedupHash as string);
    const existing = await targetEvents.find({ $or: [{ _id: { $in: ids } }, { dedupHash: { $in: hashes } }] },
      { projection: { _id: 1, dedupHash: 1 } }).toArray();
    const existingIds = new Set(existing.map(row => row._id.toString()));
    const existingHashes = new Set(existing.map(row => row.dedupHash as string));
    for (const document of documents) {
      if (existingIds.has(document._id.toString())) { skippedExistingId++; continue; }
      if (existingHashes.has(document.dedupHash)) { skippedExistingHash++; continue; }
      if (APPLY) {
        try {
          const result = await targetEvents.updateOne({ _id: document._id,
            createdByUserId: { $exists: false }, source: { $ne: 'manual' } },
          { $setOnInsert: document }, { upsert: true });
          inserted += result.upsertedCount;
          if (result.upsertedCount) insertedIds.push(document._id);
          if (!result.upsertedCount) skippedConcurrentCollision++;
        } catch (error) {
          if ((error as { code?: number }).code !== 11000) throw error;
          skippedConcurrentCollision++;
        }
      }
      existingIds.add(document._id.toString());
      existingHashes.add(document.dedupHash);
    }
    const importedRows = ids.length ? await targetEvents.find({ $and: [upcoming, { _id: { $in: ids } }] },
      { projection: { _id: 1 } }).toArray() : [];
    const importedIds = importedRows.map(row => row._id);
    const unsafeCopies = insertedIds.length ? await targetEvents.countDocuments({ _id: { $in: insertedIds },
      $or: [{ createdByUserId: { $exists: true } }, { visibility: { $in: ['private', 'pending'] } },
        { deletedAt: { $ne: null } }, { source: 'manual' }, { googleId: { $exists: true } },
        { phone: { $exists: true } }, { notes: { $exists: true } }, { extraction: { $exists: true } }] }) : 0;
    const copiedRows = insertedIds.length ? await targetEvents.find({ _id: { $in: insertedIds } }).toArray() : [];
    const allowedKeys = new Set(['_id', ...IMPORT_FIELDS]);
    const unexpectedFieldDocuments = copiedRows.filter(row => Object.keys(row).some(key => !allowedKeys.has(key))).length;
    if (unsafeCopies || unexpectedFieldDocuments || copiedRows.length !== inserted) {
      throw new Error('Post-import public boundary check failed');
    }
    const report = {
      observedAt: new Date().toISOString(), mode: APPLY ? 'applied' : 'dry-run', source: {
        database: sourceIdentity.database, origin: 'Existing Desktop PulseBLR configuration; read-only Event queries',
        totalEventDocuments: totalEvents, publicScrapedDocuments: publicScraped,
        publicScrapedTechDocuments: publicScrapedTech, eligibleUpcomingPublicScrapedTechDocuments: eligible,
        techDateRange: allTechRange, eligibleDateRange: upcomingRange,
        eligibleBySource: bySource.map(row => ({ source: row._id, count: row.count })),
        commands: [...sourceCommands].sort(), collectionsRead: ['events'],
      }, target: { database: TARGET_DATABASE, localPreview: BASE, serverCanary: APPLY ? 'passed before import' : 'not run in dry-run',
        eventDocumentsBefore: targetBefore, eventDocumentsAfter: await targetEvents.countDocuments({}),
        inserted, wouldInsert: documents.length - skippedExistingId - skippedExistingHash,
        skippedExistingId, skippedExistingHash, skippedConcurrentCollision,
        eligibleSourceIdsPresent: importedIds.length, unsafeCopies, unexpectedFieldDocuments,
      }, policy: {
        sourceWrites: false, targetEventDeletes: false, existingTargetEventUpdates: false,
        sourceIdsPreserved: true, selection: 'publicEventScope(null), no createdByUserId, non-manual source, buildEventFilter techOnly + includeOngoing',
        allowlist: IMPORT_FIELDS, sourcePrivatePeopleOrAccountsRead: false, scrapingOrLLMCalls: false,
        temporaryServerCanary: 'Existing guarded diagnostic creates and removes one exact synthetic account in the isolated target before import.',
        excluded: ['owned/manual events', 'private/pending/deleted events', 'users', 'people', 'contacts', 'folders',
          'tracker rows', 'credentials', 'googleId', 'phone', 'private notes', 'extraction text and model responses'],
      }, examples: documents.slice(0, 8).map(row => ({ id: row._id.toString(), title: row.title,
        source: row.source, startDateTime: row.startDateTime, endDateTime: row.endDateTime,
        sourceUrl: row.sourceUrl, previewPath: `/events/${row._id}` })),
      limitation: eligible ? 'Public scraped event snapshot only. Source freshness is reported, not refreshed; existing preview rows are preserved rather than synchronized.'
        : 'No upcoming public scraped tech events are available. Source was not refreshed or altered.',
    };
    if (APPLY) {
      await mkdir(dirname(REPORT_PATH), { recursive: true });
      await writeFile(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    }
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await Promise.allSettled([sourceClient.close(), targetClient.close()]);
  }
}

main().catch(error => {
  console.error(`Public preview import failed (${error instanceof Error ? error.name : 'unknown error'}). Connection details are omitted.`);
  process.exitCode = 1;
});
