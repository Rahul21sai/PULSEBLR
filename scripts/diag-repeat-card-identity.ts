import './load-env';
import mongoose from 'mongoose';
import { spawnSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import connectDB from '../lib/mongodb';
import Contact from '../lib/models/Contact';
import Folder from '../lib/models/Folder';
import Person from '../lib/models/Person';
import TrackerEntry from '../lib/models/TrackerEntry';
import { detectRepeatConnections } from '../lib/helpers/phase6';

const USER_IDS = ['diag:repeat-card-identity', 'diag:repeat-card-identity-other'];
const PROFILE_ID = 'cp_AbCdEfGhIjKlMnOpQrSt_9';
const results: { label: string; passed: boolean }[] = [];
function check(label: string, passed: boolean) {
  results.push({ label, passed });
  console.log(`${passed ? 'PASS' : 'FAIL'} ${label}`);
  if (!passed) throw new Error(label);
}

async function cleanup() {
  const scope = { userId: { $in: USER_IDS } };
  await Promise.all([Contact.deleteMany(scope), Folder.deleteMany(scope), Person.deleteMany(scope), TrackerEntry.deleteMany(scope)]);
}

async function main() {
  const base = new URL(process.env.PULSEBLR_BASE_URL ?? 'http://localhost:3207');
  if (base.hostname !== 'localhost' || base.protocol !== 'http:') throw new Error('Requires the isolated localhost server');
  const uri = process.env.MONGODB_URI;
  if (!uri || !/^pulseblr_hobnob_[a-zA-Z0-9_]+$/.test(new URL(uri).pathname.slice(1))) throw new Error('Requires the isolated fixture database');
  const guard = spawnSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/diag-hobnob-people.ts', '--verify-server-only'],
    { cwd: process.cwd(), env: { ...process.env, PULSEBLR_BASE_URL: base.origin }, encoding: 'utf8', timeout: 90000 });
  if (guard.status !== 0) throw new Error('Database/server pairing guard failed');
  await connectDB();
  let completed = false;
  try {
    await cleanup();
    const [userId, other] = USER_IDS;
    const firstEvent = new mongoose.Types.ObjectId();
    const secondEvent = new mongoose.Types.ObjectId();
    const folder = await Folder.create({ userId, name: 'QA repeat first context', eventId: firstEvent });
    const person = await Person.create({ userId, displayName: 'QA Asha', sourceProfileId: PROFILE_ID,
      contactKeys: [`card:${PROFILE_ID}`, 'li:repeat-asha', 'nm:qa asha'] });
    await Contact.create({ userId, folderId: folder._id, personId: person._id, clientId: 'repeat-legacy-nm', name: 'QA Asha' });
    await Contact.create({ userId, folderId: folder._id, personId: person._id, clientId: 'repeat-card', name: 'QA Asha', sourceProfileId: PROFILE_ID });
    const tracker = await TrackerEntry.create({ userId, eventId: secondEvent, connections: [{ name: 'QA Asha' }] });
    check('a legacy namesake cannot turn a card profile into a repeat', (await detectRepeatConnections(userId)).length === 0);

    tracker.connections.push({ name: 'QA renamed Asha', linkedin: 'https://www.linkedin.com/in/repeat-asha?fromQR=1' });
    await tracker.save();
    const repeated = await detectRepeatConnections(userId);
    check('a pasted LinkedIn URL joins the card profile at a distinct event', repeated.length === 1 && repeated[0].eventCount === 2 && repeated[0].contactKey === `card:${PROFILE_ID}`);
    check('canonical repeat reports card tier and the original event IDs', repeated[0].matchedOn === 'card' &&
      repeated[0].eventIds.includes(String(firstEvent)) && repeated[0].eventIds.includes(String(secondEvent)));

    tracker.eventId = firstEvent;
    await tracker.save();
    check('contact and tracker references to the same pruned event count only once', (await detectRepeatConnections(userId)).length === 0);

    const otherFolder = await Folder.create({ userId: other, name: 'QA repeat other context', eventId: secondEvent });
    const otherPerson = await Person.create({ userId: other, displayName: 'QA Asha', sourceProfileId: PROFILE_ID, contactKeys: [`card:${PROFILE_ID}`] });
    await Contact.create({ userId: other, folderId: otherFolder._id, personId: otherPerson._id, clientId: 'repeat-other-card', name: 'QA Asha', sourceProfileId: PROFILE_ID });
    check('another recipient cannot contribute an event to the first recipient', (await detectRepeatConnections(userId)).length === 0);
    completed = true;
  } finally {
    await cleanup();
    const scope = { userId: { $in: USER_IDS } };
    const remaining = await Promise.all([Contact.countDocuments(scope), Folder.countDocuments(scope), Person.countDocuments(scope), TrackerEntry.countDocuments(scope)]);
    check('only the two dedicated fixture identities are cleaned and no fixture rows remain', remaining.every(count => count === 0));
    await mongoose.disconnect();
    await writeFile('docs/verification/hobnob-parity/repeat-card-identity.json', JSON.stringify({
      passed: completed && results.every(result => result.passed), scope: 'Isolated database; only two dedicated synthetic identity scopes; no Event rows written or deleted', results,
    }, null, 2) + '\n');
  }
  console.log(`${results.length}/${results.length} repeat identity checks passed`);
}

main().catch(error => { console.error(error instanceof Error ? error.message : 'Repeat identity diagnostic failed'); process.exitCode = 1; });
