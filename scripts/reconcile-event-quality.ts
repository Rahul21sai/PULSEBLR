// Run after full ingestion so events absent from today's directories are
// checked too. Dry by default. Never modify personal, deleted or merged rows.
import './load-env';
import { MongoClient, type ObjectId } from 'mongodb';
import { scrapedPublicOnly } from '../lib/admin/event-date-audit';
import { conferenceEnd } from '../lib/scrapers/adapters/reviewed-events';
import { mapPool } from '../lib/scrapers/core/http';
import {
  checkTicket, reviewedNotice, ticketChange, ticketPage, type TicketListing,
} from '../lib/scrapers/core/ticket-status';

type Listing = TicketListing & {
  _id: ObjectId;
  updatedAt?: Date;
  endDateTime?: Date;
  dateOnlyStart?: boolean;
  isTechEvent: boolean;
};

async function reconcile() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Missing database configuration');
  const apply = process.argv.slice(2).join(' ') === '--apply';
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
  try {
    const now = new Date();
    const events = client.db().collection<Listing>('events');
    const rows = await events.find({
      $and: [scrapedPublicOnly, {
        isTechEvent: true, sourceUrl: { $type: 'string' }, title: { $type: 'string' },
        startDateTime: { $gte: new Date(+now - 30 * 86400000) },
        $or: [{ startDateTime: { $gte: now } }, { endDateTime: { $gte: now } }],
      }],
    }, { projection: {
      title: 1, source: 1, sourceUrl: 1, updatedAt: 1, soldOut: 1, registrationState: 1,
      registrationCheckedAt: 1, startDateTime: 1, endDateTime: 1, dateOnlyStart: 1,
    } }).toArray();

    const stats = { apply, inspected: rows.length, checked: 0, unknown: 0, reviewed: 0,
      open: 0, waitlist: 0, closed: 0, soldOut: 0, ranges: 0, changed: 0, written: 0, conflicts: 0 };
    const results = await mapPool(rows, 2, async row => {
      const end = conferenceEnd(row);
      if (end) stats.ranges++;
      const check = !!ticketPage(row.sourceUrl);
      const live = check ? await checkTicket(row) : undefined;
      const status = live ?? reviewedNotice(row);
      if (check) {
        stats.checked++;
        if (status) stats[status]++;
        else stats.unknown++;
        if (status && !live) stats.reviewed++;
      }
      const ticket = ticketChange(row, status);
      if (!end && !ticket) return true;
      stats.changed++;
      if (!apply) return true;
      const result = await events.updateOne({
        ...scrapedPublicOnly, _id: row._id, source: row.source, sourceUrl: row.sourceUrl,
        title: row.title, startDateTime: row.startDateTime, updatedAt: row.updatedAt ?? { $exists: false },
        isTechEvent: true,
      }, {
        $set: {
          updatedAt: new Date(),
          ...(end ? { endDateTime: end } : {}),
          ...(ticket ? { soldOut: ticket.soldOut, registrationCheckedAt: now } : {}),
          ...(ticket?.registrationState ? { registrationState: ticket.registrationState } : {}),
        },
        ...(ticket && !ticket.registrationState ? { $unset: { registrationState: '' as const } } : {}),
      });
      if (result.matchedCount) stats.written++;
      else stats.conflicts++;
      return true;
    });
    console.log('Event quality:', JSON.stringify(stats));
    if (results.includes(null) || stats.conflicts) throw new Error('Incomplete reconciliation');
  } finally {
    await client.close();
  }
}

reconcile().catch(() => {
  console.error('Event quality refresh incomplete. Review the summary and retry.');
  process.exitCode = 1;
});
