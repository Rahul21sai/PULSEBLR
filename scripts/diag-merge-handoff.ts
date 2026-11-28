import './load-env';
import mongoose from 'mongoose';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import Contact, { type IContact } from '../lib/models/Contact';
import Person, { type IPerson } from '../lib/models/Person';
import Interaction from '../lib/models/Interaction';
import Folder from '../lib/models/Folder';
import User from '../lib/models/User';
import { newCardProfileId } from '../lib/cards/profile-id-server';
import { mergePersons, unmergePersons } from '../lib/people/service';
import { upsertContact } from '../lib/contacts/service';
import type { ContactInput } from '../lib/contacts/types';

const BASE = process.env.PULSEBLR_BASE_URL || 'http://localhost:3207';
const USER_ID = 'devlogin:source-handoff-diag@pulseblr.test';
const RUN_ID = randomUUID();
const checks: { label: string; passed: boolean }[] = [];
const REPORT_DIR = join(process.cwd(), 'docs/verification/hobnob-parity');
const inflight: Promise<unknown>[] = [];
type SavePrototype = { save: (this: mongoose.Document, ...args: unknown[]) => Promise<unknown> };
const personPrototype = Person.prototype as unknown as SavePrototype;
const contactPrototype = Contact.prototype as unknown as SavePrototype;
const personSave = personPrototype.save;
const contactSave = contactPrototype.save;

function check(label: string, passed: boolean) {
  checks.push({ label, passed });
  console.log(`${passed ? 'PASS' : 'FAIL'} ${label}`);
  if (!passed) throw new Error(label);
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

async function bounded<T>(promise: Promise<T>, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([promise, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`${label} timed out`)), 25_000); })]);
  } finally { clearTimeout(timer); }
}

async function pairingProof() {
  const code = await new Promise<number>((resolve, reject) => {
    const child = spawn(process.execPath, [join(process.cwd(), 'node_modules/tsx/dist/cli.mjs'),
      join(process.cwd(), 'scripts/diag-hobnob-people.ts'), '--verify-server-only'], {
      cwd: process.cwd(), stdio: 'inherit', windowsHide: true, env: { ...process.env, PULSEBLR_BASE_URL: BASE },
    });
    child.once('error', reject);
    child.once('close', result => resolve(result ?? 1));
  });
  check('existing isolated database/API pairing proof succeeds', code === 0);
}

async function cleanup() {
  const owned = { userId: USER_ID };
  await Promise.all([Contact.deleteMany(owned), Person.deleteMany(owned), Interaction.deleteMany(owned), Folder.deleteMany(owned),
    User.deleteMany({ googleId: USER_ID })]);
}

async function pair(folderId: string, tag: string) {
  const sourceProfileId = newCardProfileId();
  const winnerInput: ContactInput = { clientId: `${RUN_ID}-${tag}-winner`, folderId, name: `QA ${tag} plain winner`,
    linkedin: `https://www.linkedin.com/in/handoff-${RUN_ID}-${tag}-winner` };
  const loserInput: ContactInput = { clientId: `${RUN_ID}-${tag}-loser`, folderId, name: `QA ${tag} card loser`, sourceProfileId,
    linkedin: `https://www.linkedin.com/in/handoff-${RUN_ID}-${tag}-card` };
  const winner = (await upsertContact(USER_ID, folderId, winnerInput)).contact;
  const loser = (await upsertContact(USER_ID, folderId, loserInput)).contact;
  if (!winner.personId || !loser.personId || String(winner.personId) === String(loser.personId)) throw new Error('Fixture pair did not create distinct attached persons');
  return { sourceProfileId, winner, loser, winnerId: String(winner.personId), loserId: String(loser.personId), loserInput };
}

async function atOwner(contactId: mongoose.Types.ObjectId | string, personId: string) {
  const contact = await Contact.findOne({ _id: contactId, userId: USER_ID }).lean();
  const met = await Interaction.find({ userId: USER_ID, contactId, kind: 'met' }).lean();
  return Boolean(contact && String(contact.personId) === personId && met.length === 1 && String(met[0].personId) === personId);
}

async function beforeMarker(folderId: string) {
  const fixture = await pair(folderId, 'before-marker');
  const reached = deferred(), release = deferred();
  let paused = false;
  personPrototype.save = function (...args) {
    const person = this as IPerson;
    if (!paused && person.userId === USER_ID && String(person._id) === fixture.loserId && person.mergedInto) {
      paused = true; reached.resolve();
      return release.promise.then(() => personSave.apply(this, args));
    }
    return personSave.apply(this, args);
  };
  const merging = mergePersons(USER_ID, fixture.loserId, fixture.winnerId);
  inflight.push(merging);
  try {
    await bounded(reached.promise, 'before-marker barrier');
    const late = (await upsertContact(USER_ID, folderId, { ...fixture.loserInput, clientId: `${RUN_ID}-late-before-marker`, name: 'QA late card before marker' })).contact;
    check('barrier exercises a completed capture before the loser marker', await atOwner(late._id, fixture.loserId));
    release.resolve();
    await bounded(merging, 'merge catch-up');
    check('post-marker catch-up moves that late Contact and its one met row', await atOwner(late._id, fixture.winnerId));
    check('initial card capture also belongs to the live winner', await atOwner(fixture.loser._id, fixture.winnerId));
    await unmergePersons(USER_ID, fixture.loserId);
    check('unmerge returns the late source capture to its source owner', await atOwner(late._id, fixture.loserId));
    check('unmerge preserves the original plain LinkedIn winner capture', await atOwner(fixture.winner._id, fixture.winnerId));
  } finally {
    release.resolve();
    await Promise.allSettled([merging]);
    personPrototype.save = personSave;
  }
}

async function afterMarker(folderId: string) {
  const fixture = await pair(folderId, 'after-marker');
  const reached = deferred(), release = deferred();
  const payload: ContactInput = { ...fixture.loserInput, clientId: `${RUN_ID}-late-after-marker`, name: 'QA stale card attach after marker' };
  let paused = false;
  contactPrototype.save = function (...args) {
    const contact = this as IContact;
    if (!paused && contact.userId === USER_ID && contact.clientId === payload.clientId && !contact.isNew && String(contact.personId) === fixture.loserId) {
      paused = true; reached.resolve();
      return release.promise.then(() => contactSave.apply(this, args));
    }
    return contactSave.apply(this, args);
  };
  const capturing = upsertContact(USER_ID, folderId, payload);
  inflight.push(capturing);
  try {
    await bounded(reached.promise, 'stale attach barrier');
    await mergePersons(USER_ID, fixture.loserId, fixture.winnerId);
    check('the loser marker is committed before the paused stale attachment resumes', Boolean(await Person.exists({ _id: fixture.loserId, userId: USER_ID, mergedInto: fixture.winnerId })));
    release.resolve();
    const late = (await bounded(capturing, 'canonical capture settlement')).contact;
    check('post-write canonical settlement repairs the stale Contact and one met row', await atOwner(late._id, fixture.winnerId));
    const winner = await Person.findOne({ _id: fixture.winnerId, userId: USER_ID }).lean();
    check('destination counters are recomputed after settlement', winner?.interactionCount === await Interaction.countDocuments({ userId: USER_ID, personId: fixture.winnerId }));

    await Contact.updateOne({ _id: late._id, userId: USER_ID }, { $set: { personId: fixture.loserId } });
    await Interaction.updateMany({ userId: USER_ID, contactId: late._id, kind: 'met' }, { $set: { personId: fixture.loserId } });
    const replayed = await upsertContact(USER_ID, folderId, payload);
    check('source replay repairs an existing nonempty tombstone pointer without a new Contact', !replayed.created && String(replayed.contact._id) === String(late._id) && await atOwner(late._id, fixture.winnerId));
    check('replay leaves exactly one Contact and one met interaction', await Contact.countDocuments({ userId: USER_ID, clientId: payload.clientId }) === 1 &&
      await Interaction.countDocuments({ userId: USER_ID, contactId: late._id, kind: 'met' }) === 1);
    check('the unique source claim stays on its original merge tombstone', await Person.countDocuments({ userId: USER_ID, sourceProfileId: fixture.sourceProfileId }) === 1 &&
      Boolean(await Person.exists({ _id: fixture.loserId, userId: USER_ID, sourceProfileId: fixture.sourceProfileId })));
  } finally {
    release.resolve();
    await Promise.allSettled([capturing]);
    contactPrototype.save = contactSave;
  }
}

async function main() {
  if (!process.argv.includes('--run')) {
    console.log('Plan only: no database connection or writes. Run with --run against the paired localhost pulseblr_hobnob_* test database.');
    return;
  }
  const origin = new URL(BASE);
  if (origin.protocol !== 'http:' || origin.hostname !== 'localhost' || origin.pathname !== '/' || origin.username || origin.password || origin.search || origin.hash) throw new Error('Requires a plain HTTP localhost base URL');
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error('Requires the isolated MONGODB_URI');
  const database = decodeURIComponent(new URL(uri).pathname.slice(1));
  if (!/^pulseblr_hobnob_[A-Za-z0-9_]+$/.test(database)) throw new Error('Refusing a database outside pulseblr_hobnob_*');
  await pairingProof();
  await mongoose.connect(uri);
  if (mongoose.connection.name !== database) throw new Error('Connected database differs from its test marker');
  try {
    await cleanup();
    await User.create({ googleId: USER_ID, email: 'source-handoff-diag@pulseblr.test', name: 'QA handoff fixture' });
    const folder = await Folder.create({ userId: USER_ID, name: 'QA merge handoff context' });
    await beforeMarker(String(folder._id));
    await afterMarker(String(folder._id));
    check('the dedicated fixture has no Contact pointing to a tombstone', await Contact.countDocuments({ userId: USER_ID,
      personId: { $in: await Person.find({ userId: USER_ID, mergedInto: { $ne: null } }).distinct('_id') } }) === 0);
  } catch (error) {
    checks.push({ label: 'all bounded handoff scenarios complete', passed: false });
    throw error;
  } finally {
    personPrototype.save = personSave;
    contactPrototype.save = contactSave;
    await Promise.allSettled(inflight);
    await cleanup();
    check('only dedicated handoff fixture rows are cleaned', await Contact.countDocuments({ userId: USER_ID }) === 0 && await Person.countDocuments({ userId: USER_ID }) === 0);
    await mkdir(REPORT_DIR, { recursive: true });
    await writeFile(join(REPORT_DIR, 'merge-handoff-qa.json'), JSON.stringify({ database, baseURL: BASE, checks,
      scope: 'Two deterministic service-level barriers in an isolated DB; temporary save wrappers exist in this diagnostic process only and are restored; no production hooks or reference browser changes' }, null, 2));
    await mongoose.disconnect();
    console.log(`${checks.filter(item => item.passed).length}/${checks.length} handoff checks passed.`);
  }
}

main().catch(async error => { console.error(error instanceof Error ? error.message : 'Handoff diagnostic failed'); await mongoose.disconnect(); process.exitCode = 1; });
