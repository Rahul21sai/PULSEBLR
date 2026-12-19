// Dry run by default. Only the reviewed public identities can be changed.
import './load-env';
import { MongoClient, type ClientSession } from 'mongodb';
import { listingReviewWrite, planListingReview, reviewScope, type ReviewRow } from '../lib/admin/listing-review';

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Missing MongoDB configuration');
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10_000 });
  const events = client.db().collection<ReviewRow>('events');
  const read = async (session?: ClientSession) => planListingReview(await events.find(reviewScope, {
    session, maxTimeMS: 15_000,
    projection: { title: 1, source: 1, sourceUrl: 1, startDateTime: 1, updatedAt: 1 },
  }).toArray());
  const counts = ({ changes, preferredCount }: ReturnType<typeof planListingReview>) => ({
    unavailable: changes.filter(c => !c.preferredId).length,
    duplicateCopies: changes.filter(c => c.preferredId).length,
    preferred: preferredCount,
  });

  try {
    console.log('Listing review before', counts(await read()));
    if (!process.argv.includes('--apply')) return;
    const applied = await client.withSession(session => session.withTransaction(async () => {
      const plan = await read(session);
      for (const change of plan.changes) {
        const { filter, update } = listingReviewWrite(change);
        const result = await events.updateOne(filter, update, { session });
        if (result.modifiedCount !== 1) throw new Error('Listing changed during review');
      }
      if ((await read(session)).changes.length) throw new Error('Incomplete listing review');
      return counts(plan);
    }));
    console.log('Listing review applied', applied);
    const after = await read();
    console.log('Listing review after', counts(after));
    if (after.changes.length) throw new Error('Unexpected listing replay');
  } finally {
    await client.close();
  }
}

main().catch(() => {
  // Keep driver details and individual records out of public workflow logs.
  console.error('Listing review failed. Check that each preferred event is still active and unique.');
  process.exitCode = 1;
});
