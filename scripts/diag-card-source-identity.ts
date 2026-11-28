/** Schema-only checks: no database connection, server, environment loading or writes. */
import mongoose from 'mongoose';
import Contact from '../lib/models/Contact';

const profileId = 'cp_AbCdEfGhIjKlMnOpQrSt_9';
const otherProfileId = 'cp_ZyXwVuTsRqPoNmLkJiHg_9';
let checks = 0;
let failures = 0;

function check(label: string, passed: boolean) {
  checks++;
  if (!passed) failures++;
  console.log(`${passed ? 'PASS' : 'FAIL'} ${label}`);
}

function capture(fields: Record<string, unknown>) {
  return new Contact({ userId: 'schema-only-card-source', folderId: new mongoose.Types.ObjectId(),
    clientId: 'schema-only-capture', name: 'QA Card Source', ...fields });
}

async function errorOf(document: mongoose.Document) {
  try { await document.validate(); return null; }
  catch (error) { return error as mongoose.Error.ValidationError; }
}

async function main() {
  const published = capture({ sourceProfileId: profileId, linkedinSlug: 'old-channel' });
  check('a new capture accepts a valid published profile identifier', await errorOf(published) === null && published.sourceProfileId === profileId);
  check('first validation derives the card key ahead of contact channels', published.contactKey === `card:${profileId}`);
  published.sourceProfileId = otherProfileId;
  await published.validate();
  check('a source change before first persistence recomputes its card key', published.contactKey === `card:${otherProfileId}`);

  for (const value of ['cp_bad', 'AbCdEfGhIjKlMnOpQrSt_9', '507f1f77bcf86cd799439011', ` ${profileId}`, `${profileId} `, `${profileId}?event=private`, null]) {
    const error = await errorOf(capture({ sourceProfileId: value }));
    check('a supplied malformed source profile is rejected on its own schema path', Boolean(error?.errors?.sourceProfileId));
  }

  const legacy = capture({ linkedinSlug: 'legacy-channel' });
  check('an absent source profile preserves legacy validation and key derivation', await errorOf(legacy) === null && legacy.contactKey === 'li:legacy-channel');

  const saved = Contact.hydrate({ _id: new mongoose.Types.ObjectId(), userId: 'schema-only-card-source',
    folderId: new mongoose.Types.ObjectId(), clientId: 'persisted-card-capture', name: 'QA Card Source',
    sourceProfileId: profileId, contactKey: `card:${profileId}`, capturedVia: 'card-page' });
  saved.sourceProfileId = otherProfileId;
  check('an existing source identifier ignores replacement', saved.sourceProfileId === profileId);
  saved.set('sourceProfileId', undefined);
  check('an existing source identifier ignores removal', saved.sourceProfileId === profileId);
  saved.name = 'QA Renamed Card Source';
  saved.linkedinSlug = 'new-channel';
  saved.email = 'changed@example.test';
  await saved.validate();
  check('name and channel changes retain the primary card identity', saved.contactKey === `card:${profileId}`);

  const oldCapture = Contact.hydrate({ _id: new mongoose.Types.ObjectId(), userId: 'schema-only-card-source',
    folderId: new mongoose.Types.ObjectId(), clientId: 'legacy-persisted-capture', name: 'QA Legacy Capture',
    contactKey: 'nm:qa legacy capture', capturedVia: 'manual' });
  oldCapture.sourceProfileId = profileId;
  oldCapture.set('sourceProfileId', otherProfileId);
  await oldCapture.validate();
  check('a source identifier absent at capture time cannot be added afterwards', oldCapture.sourceProfileId === undefined);
  check('ignoring a late source identifier preserves the legacy capture key', oldCapture.contactKey === 'nm:qa legacy capture');

  console.log(`${checks - failures}/${checks} schema-only checks passed; no database connection or writes.`);
  if (failures) process.exitCode = 1;
}

main().catch(() => { console.error('Schema-only card source diagnostic failed'); process.exitCode = 1; });
