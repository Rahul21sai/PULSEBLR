import './load-env';
import mongoose from 'mongoose';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import Folder from '../lib/models/Folder';
import User from '../lib/models/User';
import Event from '../lib/models/Event';
import Contact from '../lib/models/Contact';
import Person from '../lib/models/Person';
import Interaction from '../lib/models/Interaction';
import TrackerEntry from '../lib/models/TrackerEntry';
import { publicEventScope } from '../lib/events/query';
import { eventFolderName } from '../lib/contacts/event-folder';

const DATABASE = 'pulseblr_hobnob_20261027';
const BASE = process.env.PULSEBLR_BASE_URL || 'http://localhost:3207';
const EMAILS = ['workspace-capture-diag@pulseblr.test', 'workspace-capture-other@pulseblr.test'] as const;
const USER_IDS = EMAILS.map(email => `devlogin:${email}`);
const EVENT_IDS = ['6addb45ce5b176187cb4b860', '6ad5cf28dbec857d6821d2b3'] as const;
const REPORT_PATH = resolve('docs/verification/combined-workspace/capture-api.json');
const checks: Array<{ name: string; passed: boolean; detail?: string }> = [];
const startedAt = new Date().toISOString();

interface CaptureBody { folder?: { _id: string; eventId: string } | null; created?: boolean; error?: string }
interface Result { status: number; body: CaptureBody; cacheControl: string | null }

function check(name: string, passed: boolean, detail?: string) {
  checks.push({ name, passed, ...(detail ? { detail } : {}) });
  console.log(`${passed ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
}

function requireValue<T>(value: T | undefined | null, label: string): T {
  if (value == null) throw new Error(`Missing ${label}`);
  return value;
}

class Session {
  private cookies = new Map<string, string>();
  userId = '';

  async fetch(path: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    if (this.cookies.size) headers.set('Cookie', [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; '));
    const response = await fetch(BASE + path, { ...init, headers, redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(90_000) });
    for (const line of response.headers.getSetCookie()) {
      const pair = line.split(';')[0];
      const separator = pair.indexOf('=');
      if (separator > 0) this.cookies.set(pair.slice(0, separator), pair.slice(separator + 1));
    }
    return response;
  }

  async result(path: string, init: RequestInit = {}): Promise<Result> {
    const response = await this.fetch(path, init);
    const body = await response.json().catch(() => ({})) as CaptureBody;
    return { status: response.status, body, cacheControl: response.headers.get('cache-control') };
  }

  get(eventId: string) { return this.result(`/api/folders/for-event?eventId=${encodeURIComponent(eventId)}`); }
  prepare(eventId: string, confirm: unknown = true) {
    return this.result('/api/folders/for-event', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventId, confirm }) });
  }

  async signIn(email: string) {
    const csrfResponse = await this.fetch('/api/auth/csrf');
    const csrf = await csrfResponse.json() as { csrfToken: string };
    await this.fetch('/api/auth/callback/dev-login', { method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ email, csrfToken: csrf.csrfToken, callbackUrl: BASE, json: 'true' }).toString() });
    const response = await this.fetch('/api/auth/session');
    const session = await response.json() as { user?: { id?: string } };
    this.userId = session.user?.id ?? '';
    if (this.userId !== `devlogin:${email}`) throw new Error('Dedicated diagnostic sign-in failed');
    return this;
  }
}

function verifyServer(): Promise<void> {
  return new Promise((accept, reject) => {
    const child = spawn(process.execPath, [resolve('node_modules/tsx/dist/cli.mjs'),
      resolve('scripts/diag-hobnob-people.ts'), '--verify-server-only'], {
      cwd: process.cwd(), env: { ...process.env, PULSEBLR_BASE_URL: BASE }, stdio: 'inherit', windowsHide: true,
    });
    child.once('error', () => reject(new Error('Unable to run the existing isolated-server canary')));
    child.once('exit', code => code === 0 ? accept() : reject(new Error('Existing isolated-server canary failed')));
  });
}

async function counts() {
  const scope = { userId: { $in: USER_IDS } };
  const values = await Promise.all([Folder.countDocuments(scope), Contact.countDocuments(scope),
    Person.countDocuments(scope), Interaction.countDocuments(scope), TrackerEntry.countDocuments(scope),
    User.countDocuments({ googleId: { $in: USER_IDS }, email: { $in: EMAILS } })]);
  return Object.fromEntries(['folders', 'contacts', 'people', 'interactions', 'tracker', 'users'].map((key, index) => [key, values[index]]));
}

async function cleanup() {
  const scope = { userId: { $in: USER_IDS } };
  await Promise.all([Folder.deleteMany(scope), Contact.deleteMany(scope), Person.deleteMany(scope),
    Interaction.deleteMany(scope), TrackerEntry.deleteMany(scope),
    User.deleteMany({ googleId: { $in: USER_IDS }, email: { $in: EMAILS } })]);
  return counts();
}

async function eventSnapshot() {
  return JSON.stringify(await Event.find({ _id: { $in: EVENT_IDS } })
    .select('title source sourceUrl startDateTime endDateTime dedupHash clusterKey updatedAt visibility createdByUserId deletedAt')
    .sort({ _id: 1 }).lean());
}

async function exercise() {
  const owner = await new Session().signIn(EMAILS[0]);
  const other = await new Session().signIn(EMAILS[1]);
  check('two dedicated diagnostic actors sign in as distinct non-production identities',
    owner.userId === USER_IDS[0] && other.userId === USER_IDS[1]);
  const events = await Event.find({ $and: [{ _id: { $in: EVENT_IDS } }, publicEventScope(null),
    { createdByUserId: { $exists: false }, source: { $ne: 'manual' }, isTechEvent: true }] }).select('title').lean();
  if (events.length !== EVENT_IDS.length) throw new Error('The two required imported public event contexts are unavailable');
  const title = requireValue(events.find(event => String(event._id) === EVENT_IDS[0])?.title, 'public event title');
  const ownerScope = { userId: owner.userId };
  const emptyLookup = await owner.get(EVENT_IDS[0]);
  check('GET missing context returns folder:null', emptyLookup.status === 200 && emptyLookup.body.folder === null);
  check('GET missing context creates zero folders', await Folder.countDocuments(ownerScope) === 0);
  check('GET capture context is private and no-store', emptyLookup.cacheControl === 'private, no-store');
  for (const confirm of [undefined, false, 'true']) {
    const result = confirm === undefined
      ? await owner.result('/api/folders/for-event', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventId: EVENT_IDS[0] }) })
      : await owner.prepare(EVENT_IDS[0], confirm);
    check(`POST requires an explicit boolean confirmation (${confirm === undefined ? 'missing' : JSON.stringify(confirm)})`, result.status === 400);
  }
  check('rejected unconfirmed requests create zero folders', await Folder.countDocuments(ownerScope) === 0);

  const boundCollision = await Folder.create({ userId: owner.userId, name: title, eventId: EVENT_IDS[1],
    note: 'workspace-capture-diag: bound collision must remain unchanged' });
  const manualCollision = await Folder.create({ userId: owner.userId, name: eventFolderName(title, 2),
    note: 'workspace-capture-diag: unlinked collision must remain unchanged' });
  const beforeCollisionLookup = await Folder.countDocuments(ownerScope);
  const collisionLookup = await owner.get(EVENT_IDS[0]);
  check('GET ignores a same-name owned folder bound to another event', collisionLookup.status === 200 && collisionLookup.body.folder === null);
  check('GET collision lookup creates zero folders', await Folder.countDocuments(ownerScope) === beforeCollisionLookup);
  const prepared = await owner.prepare(EVENT_IDS[0]);
  check('confirmed preparation succeeds', prepared.status === 201 && !!prepared.body.folder?._id, `status=${prepared.status}`);
  const preparedId = requireValue(prepared.body.folder?._id, 'prepared folder id');
  const preparedDocument = await Folder.findOne({ _id: preparedId, ...ownerScope }).lean();
  check('explicit preparation creates an owned folder bound to the chosen real event', prepared.status === 201 && prepared.body.created === true &&
    prepared.body.folder?.eventId === EVENT_IDS[0] && String(preparedDocument?.eventId) === EVENT_IDS[0]);
  check('strict preparation uses a suffix beyond both name collisions', preparedDocument?.name === eventFolderName(title, 3));
  check('prepared response is private and no-store', prepared.cacheControl === 'private, no-store');
  const existingLookup = await owner.get(EVENT_IDS[0]);
  check('GET existing context returns the prepared folder', existingLookup.status === 200 && existingLookup.body.folder?._id === preparedId);
  const replays = await Promise.all(Array.from({ length: 6 }, () => owner.prepare(EVENT_IDS[0])));
  check('six parallel replays all reuse the same folder ID', replays.every(result => result.status === 200 && result.body.folder?._id === preparedId && result.body.created === false));
  check('parallel replays retain exactly one owned folder for the chosen event', await Folder.countDocuments({ ...ownerScope, eventId: EVENT_IDS[0], implicit: { $ne: true } }) === 1);
  const boundAfter = await Folder.findById(boundCollision._id).lean();
  const manualAfter = await Folder.findById(manualCollision._id).lean();
  check('same-name folder bound elsewhere is neither returned nor repointed', String(boundAfter?.eventId) === EVENT_IDS[1] && boundAfter?.name === title && preparedId !== String(boundCollision._id));
  check('unlinked manual collision remains unlinked and unchanged', manualAfter?.eventId == null && manualAfter?.name === eventFolderName(title, 2) &&
    manualAfter?.note === 'workspace-capture-diag: unlinked collision must remain unchanged');

  const otherManual = await Folder.create({ userId: other.userId, name: title, note: 'workspace-capture-diag: other manual collision' });
  const otherMissing = await other.get(EVENT_IDS[0]);
  check('another actor cannot resolve the first actor\'s prepared folder', otherMissing.status === 200 && otherMissing.body.folder === null);
  const simultaneous = await Promise.all(Array.from({ length: 6 }, () => other.prepare(EVENT_IDS[0])));
  const otherIds = new Set(simultaneous.map(result => result.body.folder?._id));
  const otherId = requireValue(simultaneous[0].body.folder?._id, 'parallel prepared folder id');
  check('six simultaneous first preparations settle on one new folder ID', simultaneous.every(result => [200, 201].includes(result.status)) && otherIds.size === 1 &&
    simultaneous.filter(result => result.status === 201).length === 1 && otherId !== preparedId);
  check('simultaneous first preparation persists exactly one event-bound folder', await Folder.countDocuments({ userId: other.userId, eventId: EVENT_IDS[0] }) === 1);
  const otherPrepared = await Folder.findById(otherId).lean();
  const otherManualAfter = await Folder.findById(otherManual._id).lean();
  check('strict preparation does not adopt an unlinked same-name manual folder', otherManualAfter?.eventId == null && otherPrepared?.name === eventFolderName(title, 2) && otherId !== String(otherManual._id));

  const archivedAt = new Date();
  await Folder.updateOne({ _id: preparedId, ...ownerScope }, { $set: { archivedAt } });
  const beforeArchived = await Folder.countDocuments(ownerScope);
  const archivedGet = await owner.get(EVENT_IDS[0]);
  const archivedPost = await owner.prepare(EVENT_IDS[0]);
  check('GET an archived capture folder returns 409', archivedGet.status === 409 && /Restore/i.test(archivedGet.body.error ?? ''));
  check('POST an archived capture folder returns 409', archivedPost.status === 409 && /Restore/i.test(archivedPost.body.error ?? ''));
  const archivedDocument = await Folder.findOne({ _id: preparedId, ...ownerScope }).lean();
  check('archive refusal does not restore or replace the folder', archivedDocument?.archivedAt?.toISOString() === archivedAt.toISOString() &&
    await Folder.countDocuments(ownerScope) === beforeArchived && await Folder.countDocuments({ ...ownerScope, eventId: EVENT_IDS[0] }) === 1);
  check('archived refusal responses remain private and no-store', archivedGet.cacheControl === 'private, no-store' && archivedPost.cacheControl === 'private, no-store');
  const otherUnaffected = await other.get(EVENT_IDS[0]);
  check('archiving one actor\'s folder leaves the other actor\'s folder usable', otherUnaffected.status === 200 && otherUnaffected.body.folder?._id === otherId);
  return events.map(event => ({ eventId: String(event._id), title: event.title }));
}

async function main() {
  const origin = new URL(BASE);
  if (origin.protocol !== 'http:' || origin.hostname !== 'localhost' || origin.username || origin.password || origin.pathname !== '/') throw new Error('Diagnostic requires an HTTP localhost origin');
  const uri = requireValue(process.env.MONGODB_URI, 'isolated MONGODB_URI');
  if (decodeURIComponent(new URL(uri).pathname.slice(1)) !== DATABASE) throw new Error('Refusing a database outside the exact approved test database');
  const anonymous = new Session();
  const invalidGet = await anonymous.get('invalid');
  check('anonymous invalid GET is refused before validation', invalidGet.status === 401);
  const invalidPost = await anonymous.result('/api/folders/for-event', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' });
  check('anonymous malformed POST is refused before JSON parsing', invalidPost.status === 401);
  if (invalidGet.status !== 401 || invalidPost.status !== 401) throw new Error('Capture route is not healthy and guarded');
  await verifyServer();
  check('existing fresh canary passed before diagnostic sign-in and writes', true);
  await mongoose.connect(uri);
  if (mongoose.connection.name !== DATABASE) throw new Error('Connected database does not match the exact test database');
  let contexts: Array<{ eventId: string; title: string }> = [];
  let errorName: string | undefined;
  const snapshot = await eventSnapshot();
  const initialEventCount = await Event.countDocuments({});
  let finalCounts: Record<string, number> = {};
  try {
    const empty = await cleanup();
    check('only the two dedicated actors are reset before running', Object.values(empty).every(count => count === 0));
    contexts = await exercise();
  } catch (error) {
    errorName = error instanceof Error ? error.name : 'unknown';
    check('diagnostic completed without an unexpected exception', false, errorName);
  } finally {
    finalCounts = await cleanup();
    check('cleanup removes every row belonging to the two exact diagnostic actors', Object.values(finalCounts).every(count => count === 0));
    check('both imported event contexts retain their original stored fields', await eventSnapshot() === snapshot);
    const finalEventCount = await Event.countDocuments({});
    const report = { startedAt, completedAt: new Date().toISOString(), baseURL: BASE, database: DATABASE,
      passed: checks.filter(item => item.passed).length, failed: checks.filter(item => !item.passed).length,
      contexts, checks, cleanup: { exactActors: ['workspace-capture-diag', 'workspace-capture-other'], remaining: finalCounts,
        importedEventsDeleted: false, eventDocumentsBefore: initialEventCount, eventDocumentsAfter: finalEventCount },
      boundaries: { sourceDatabaseOpened: false, localReviewAccountTouched: false, importedEventWrites: false,
        privateSourcePeopleReadOrCopied: false, cookiesSavedToDisk: false }, ...(errorName ? { errorName } : {}) };
    await mkdir(dirname(REPORT_PATH), { recursive: true });
    await writeFile(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    await mongoose.disconnect();
    console.log(`${report.passed}/${checks.length} capture checks passed; ${report.failed} failed. Exact-actor cleanup complete.`);
    if (report.failed) process.exitCode = 1;
  }
}

main().catch(async error => {
  console.error(`Workspace capture diagnostic stopped (${error instanceof Error ? error.name : 'unknown'}); connection details omitted.`);
  await mongoose.disconnect();
  process.exitCode = 1;
});
