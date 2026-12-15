import { canonicalOrigin } from '../lib/canonical-origin';
import { getPublicDigestWeek } from '../lib/notifications/digest';
import { formatDigestEmail } from '../lib/notifications/digest-schedule';
import { isMailRecipient, sendDigestTest } from '../lib/notifications/email';
import mongoose from 'mongoose';

async function main() {
  if (!isMailRecipient(process.env.DIGEST_TEST_EMAIL?.trim())) {
    throw new Error('A single test address is required');
  }
  const appUrl = canonicalOrigin();
  if (!appUrl.startsWith('https://')) throw new Error('HTTPS origin required');
  const { events } = await getPublicDigestWeek({ limit: 5 });
  if (!events.length) throw new Error('No available events');
  const mail = formatDigestEmail({
    appUrl, frequency: 'weekly', test: true,
    events: events.map(event => ({ ...event, id: event._id, applyLink: null })),
  });
  const result = await sendDigestTest(mail);
  if (!result.ok) throw new Error('Unconfirmed delivery');
  console.log('Provider accepted one test message with %d public events.', events.length);
}

main().catch(() => {
  console.error('Test delivery unconfirmed. Check the test inbox before retrying.');
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());
