// Read-only by default. --apply repairs impossible ends. --refresh only
// fills or corrects times backed by the public listing for an upcoming event.
import './load-env';
import { MongoClient, type Collection, type ObjectId } from 'mongodb';
import { checkPublishedTime } from '../lib/scrapers/core/published-time';
import { mapPool } from '../lib/scrapers/core/http';
import {
  dateIssues, needsEndRepair, scrapedPublicOnly, type PublishedListing,
} from '../lib/admin/event-date-audit';

const apply = process.argv.includes('--apply');
const refresh = process.argv.includes('--refresh');
const now = Date.now();
const upcoming = new Date(now - 24 * 60 * 60 * 1000);
type Listings = Collection<PublishedListing & { isTechEvent?: boolean }>;
const dates = { startDateTime: 1, endDateTime: 1, registrationDeadline: 1 };
function count(counts: Record<string, number>, key: string) {
  counts[key] = (counts[key] ?? 0) + 1;
}

// Include private, archived and past records in aggregate integrity counts.
// Don't select their titles, source URLs, user details or other content.
async function scan(events: Listings, stage: string) {
  const issues: Record<string, number> = {};
  const broken: ObjectId[] = [];
  let checked = 0;
  for await (const row of events.find({}, { projection: dates })) {
    checked++;
    for (const issue of dateIssues(row, now)) count(issues, issue);
    if (needsEndRepair(row)) broken.push(row._id);
  }
  console.log('Date audit', stage, JSON.stringify({ checked, issues, brokenEnds: broken.length }));
  return broken;
}

async function audit() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Missing MONGODB_URI');
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
  try {
    const events: Listings = client.db().collection('events');
    const broken = await scan(events, 'before');
    const listings = await events.find({
      $and: [scrapedPublicOnly, { $or: [
        { _id: { $in: broken } },
        { isTechEvent: true, $or: [
          { startDateTime: { $gte: upcoming } }, { endDateTime: { $gte: new Date(now) } },
        ] },
      ] }],
    }, { projection: { ...dates, title: 1, source: 1, sourceUrl: 1, dateOnlyStart: 1, isTechEvent: 1 } }).toArray();

    // Fetch the original public listing without credentials. A missing or ambiguous
    // schedule cannot verify a replacement. Do all writes outside mapPool.
    const comparisons = await mapPool(listings, 3, checkPublishedTime);
    const results: Record<string, number> = {};
    const repairs: { row: typeof listings[number]; start?: Date; end?: Date }[] = [];
    let eligibleBroken = 0;
    for (const [index, row] of listings.entries()) {
      const match = comparisons[index];
      count(results, match?.status ?? 'unavailable');
      if (needsEndRepair(row)) {
        eligibleBroken++;
        if (!refresh) repairs.push({ row, end: match?.verifiedStart ? undefined : match?.verifiedEnd });
        continue;
      }
      if (!row.isTechEvent || +row.startDateTime < now || !match?.verifiedEnd) continue;
      // Only restore missing times or upgrade a placeholder within its original
      // IST day. For a changed, valid end require Luma's exact title and start.
      const precise = match.verifiedStart && ['eventbrite', 'allevents'].includes(row.source);
      const missing = match.status === 'missingEnd' && row.source === 'meetup';
      const changed = match.status === 'differentEnd' && row.source === 'luma';
      if (refresh && (precise || missing || changed)) {
        repairs.push({ row, start: match.verifiedStart, end: match.verifiedEnd });
      }
    }
    const verified = repairs.filter(item => item.end).length;
    console.log('Date sources', JSON.stringify({ attempted: listings.length, results }));
    console.log('Date plan', JSON.stringify({
      apply, refresh, verified, clearImpossibleEnd: repairs.length - verified, excluded: broken.length - eligibleBroken,
    }));
    if (!apply && !refresh) return;
    if (repairs.length > 50) throw new Error('Review unusually large repair count first');
    let replaced = 0, cleared = 0, skipped = 0, upgraded = 0;
    for (const { row, start, end } of repairs) {
      if (start && await events.findOne({
        ...scrapedPublicOnly, source: row.source, sourceUrl: row.sourceUrl,
        _id: { $ne: row._id }, startDateTime: start,
      }, { projection: { _id: 1 } })) {
        skipped++;
        continue;
      }
      const result = await events.updateOne({
        ...scrapedPublicOnly, _id: row._id, source: row.source,
        sourceUrl: row.sourceUrl, title: row.title,
        startDateTime: row.startDateTime, endDateTime: row.endDateTime ?? null,
        dateOnlyStart: row.dateOnlyStart ?? { $exists: false },
        ...(refresh ? { isTechEvent: true } : {}),
      }, {
        ...(end ? { $set: {
          ...(start ? { startDateTime: start, dateOnlyStart: false } : {}),
          endDateTime: end,
        } } : { $unset: { endDateTime: '' } }),
        $currentDate: { updatedAt: true },
      });
      if (!result.modifiedCount) skipped++;
      else if (start) upgraded++;
      else if (end) replaced++;
      else cleared++;
    }
    console.log('Date repairs', JSON.stringify({ upgraded, replaced, cleared, skipped }));
    const remaining = await scan(events, 'after');
    const unresolved = await events.countDocuments({ ...scrapedPublicOnly, _id: { $in: remaining } });
    console.log('Date verification', JSON.stringify({ unresolved }));
    if (unresolved) process.exitCode = 1;
  } finally {
    await client.close();
  }
}

audit().catch(error => {
  // Public job logs must never include database details, scraped content or URLs.
  console.error('Date audit failed', error instanceof Error ? error.name : 'unknown');
  process.exitCode = 1;
});
