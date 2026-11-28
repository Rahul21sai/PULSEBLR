import './load-env';
import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import Contact from '../lib/models/Contact';
import Folder from '../lib/models/Folder';
import Person from '../lib/models/Person';
import Interaction from '../lib/models/Interaction';
import User from '../lib/models/User';
import Event from '../lib/models/Event';
import { GENERAL_FOLDER_NAME, GENERAL_FOLDER_SLUG } from '../lib/contacts/capture-context';
import type { ContactDTO, FolderDTO, MyCardDTO } from '../lib/contacts/types';

const BASE = process.env.PULSEBLR_BASE_URL || 'http://localhost:3207';
const EMAILS = ['no-event-owner@pulseblr.test', 'no-event-other@pulseblr.test'] as const;
const USER_IDS = EMAILS.map(email => `devlogin:${email}`);
const STATE_PATH = join(process.env.TEMP || tmpdir(), 'pulseblr-no-event-fixture.json');
const REPORT_PATH = join(process.cwd(), 'docs/verification/hobnob-parity/no-event-api-qa.json');
const RUN = process.argv.includes('--run');
const CLEANUP = process.argv.includes('--cleanup');
const VERIFY_ONLY = process.argv.includes('--verify-server-only');
const KEEP = process.argv.includes('--keep');

interface Cookie { name: string; value: string; domain: string; path: string; httpOnly: boolean; secure: boolean; sameSite: 'Lax' }
interface FixtureState {
  marker: 'pulseblr-no-event-fixture'; runId: string; database: string; baseURL: string; userIds: string[];
  ownerCookies: Cookie[]; visitorCookies: Cookie[]; contactIds: string[]; publicURL: string; cardToken: string;
  folderIds: { owner: string[]; visitor: string[] }; eventIds: string[];
}
interface ContactResponse { contact?: ContactDTO; created?: boolean }
interface FolderResponse { folder?: FolderDTO }
interface SyncResponse {
  contacts?: { clientId: string; ok: boolean; id?: string; duplicate?: boolean; permanent?: boolean; refusal?: string }[];
  saved?: ContactDTO[];
}
interface RepeatResponse {
  repeatConnections?: { contactKey?: string; eventCount: number; eventIds: string[]; places?: string[] }[];
}
interface CheckResult { label: string; passed: boolean; detail?: string }
const results: CheckResult[] = [];

function check(label: string, passed: boolean, detail?: string) {
  results.push({ label, passed, ...(detail ? { detail } : {}) });
  console.log(`${passed ? 'PASS' : 'FAIL'} ${label}${detail ? ` (${detail})` : ''}`);
}

function required<T>(value: T | null | undefined, label: string): T {
  if (value == null) throw new Error(`Missing ${label}`);
  return value;
}

class Session {
  private jar = new Map<string, Cookie>();
  userId = '';
  cookies() { return [...this.jar.values()]; }

  async fetch(path: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    if (this.jar.size) headers.set('Cookie', this.cookies().map(cookie => `${cookie.name}=${cookie.value}`).join('; '));
    const response = await fetch(BASE + path, { ...init, headers, redirect: 'manual', signal: AbortSignal.timeout(60_000) });
    for (const line of response.headers.getSetCookie()) {
      const pair = line.split(';')[0];
      const separator = pair.indexOf('=');
      if (separator < 1) continue;
      const name = pair.slice(0, separator);
      this.jar.set(name, { name, value: pair.slice(separator + 1), domain: new URL(BASE).hostname,
        path: '/', httpOnly: /;\s*httponly/i.test(line), secure: /;\s*secure/i.test(line), sameSite: 'Lax' });
    }
    return response;
  }

  async json<T>(path: string, init: RequestInit = {}) {
    const response = await this.fetch(path, init);
    return { response, status: response.status, body: await response.json() as T };
  }

  post<T>(path: string, body: unknown, method = 'POST') {
    return this.json<T>(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  }

  async signIn(email: typeof EMAILS[number]) {
    const csrf = await this.json<{ csrfToken: string }>('/api/auth/csrf');
    await this.fetch('/api/auth/callback/dev-login', { method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ email, csrfToken: csrf.body.csrfToken, callbackUrl: BASE, json: 'true' }).toString() });
    const session = await this.json<{ user?: { id?: string } }>('/api/auth/session');
    this.userId = session.body.user?.id ?? '';
    if (this.userId !== `devlogin:${email}`) throw new Error('Local dev-login did not issue the exact synthetic identity');
    return this;
  }
}

async function readState(database: string): Promise<FixtureState | null> {
  try {
    const state = JSON.parse(await readFile(STATE_PATH, 'utf8')) as FixtureState;
    if (state.marker !== 'pulseblr-no-event-fixture' || state.database !== database || state.baseURL !== BASE ||
      !/^[0-9a-f-]{36}$/i.test(state.runId) || !Array.isArray(state.userIds) ||
      state.userIds.length !== USER_IDS.length || state.userIds.some(id => !USER_IDS.includes(id)) ||
      !Array.isArray(state.eventIds) || state.eventIds.some(id => !/^[0-9a-f]{24}$/i.test(id))) {
      throw new Error('Existing no-event fixture state belongs to another database, server or identity set');
    }
    return state;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

async function saveState(state: FixtureState) {
  await writeFile(STATE_PATH, JSON.stringify(state, null, 2), { mode: 0o600 });
}

async function purge(state: FixtureState | null) {
  const owned = { userId: { $in: USER_IDS } };
  await Promise.all([Contact.deleteMany(owned), Folder.deleteMany(owned), Person.deleteMany(owned),
    Interaction.deleteMany(owned), User.deleteMany({ googleId: { $in: USER_IDS } })]);
  if (state?.eventIds.length) {
    await Event.deleteMany({ _id: { $in: state.eventIds }, sourceEventId: `no-event-diag-${state.runId}` });
  }
  const counts = await Promise.all([Contact.countDocuments(owned), Folder.countDocuments(owned), Person.countDocuments(owned),
    Interaction.countDocuments(owned), User.countDocuments({ googleId: { $in: USER_IDS } })]);
  const identitiesRemoved = counts.every(count => count === 0);
  check('cleanup is confined to the two exact no-event synthetic identities', identitiesRemoved);
  const eventsRemoved = !state?.eventIds.length || await Event.countDocuments({ _id: { $in: state.eventIds } }) === 0;
  check('cleanup removes its recorded fixture events without a broad event delete', eventsRemoved);
  if (!identitiesRemoved || !eventsRemoved) throw new Error('Dedicated fixture cleanup did not remove every recorded row; state is retained for inspection');
}

async function verifyServerDatabase() {
  const code = await new Promise<number>((resolve, reject) => {
    const child = spawn(process.execPath, [
      join(process.cwd(), 'node_modules/tsx/dist/cli.mjs'),
      join(process.cwd(), 'scripts/diag-hobnob-people.ts'), '--verify-server-only',
    ], {
      cwd: process.cwd(), stdio: 'inherit', windowsHide: true,
      env: { ...process.env, PULSEBLR_BASE_URL: BASE },
    });
    child.once('error', reject);
    child.once('close', exitCode => resolve(exitCode ?? 1));
  });
  check('the shared database/API pairing diagnostic succeeds before HTTP sign-in or mutations', code === 0);
  if (code !== 0) throw new Error('Shared API/database pairing proof failed; refusing HTTP sign-in and mutations');
}

async function interactionIsUnique(userId: string, contact: ContactDTO) {
  const rows = await Interaction.find({ userId, contactId: contact._id, kind: 'met' }).select('eventId').lean();
  return rows.length === 1 && rows[0].eventId == null;
}

async function exercise(state: FixtureState) {
  const anonymous = new Session();
  const invalid = { name: 'QA Invalid Context', clientId: randomUUID(), withoutEvent: 'true' };
  const anonymousPost = await anonymous.post('/api/contacts', invalid);
  const anonymousSync = await anonymous.post('/api/contacts/sync', { contacts: [invalid] });
  check('anonymous create and sync refuse before invalid context validation', anonymousPost.status === 401 && anonymousSync.status === 401);

  const owner = await new Session().signIn(EMAILS[0]);
  const other = await new Session().signIn(EMAILS[1]);
  state.ownerCookies = owner.cookies(); state.visitorCookies = other.cookies();
  await saveState(state);
  check('both dedicated synthetic accounts begin with zero folders',
    await Folder.countDocuments({ userId: owner.userId }) === 0 && await Folder.countDocuments({ userId: other.userId }) === 0);
  const bad = await owner.post('/api/contacts', invalid);
  check('bad withoutEvent shape is refused without provisioning a folder', bad.status === 400 && await Folder.countDocuments({ userId: owner.userId }) === 0);

  const directClientId = `no-event-${state.runId}-direct`;
  const directPayload = { clientId: ` ${directClientId} `, name: 'QA No Event Owner', withoutEvent: true, capturedVia: 'manual' };
  const concurrentFirst = await Promise.all([
    owner.post<ContactResponse>('/api/contacts', directPayload),
    owner.post<ContactResponse>('/api/contacts', directPayload),
  ]);
  const direct = concurrentFirst.find(result => result.status === 201) ?? concurrentFirst[0];
  const contact = required(direct.body.contact, 'direct no-event contact');
  const ownerGeneral = required(await Folder.findOne({ _id: contact.folderId, userId: owner.userId }).lean(), 'owned implicit folder');
  state.contactIds.push(contact._id); state.folderIds.owner.push(ownerGeneral._id.toString());
  await saveState(state);
  check('zero-folder capture provisions an owned implicit folder with no event', direct.status === 201 && ownerGeneral.implicit === true &&
    ownerGeneral.name === GENERAL_FOLDER_NAME && ownerGeneral.slug === GENERAL_FOLDER_SLUG && ownerGeneral.eventId == null);
  check('concurrent first replays recover one Contact, interaction and implicit folder',
    concurrentFirst.every(result => [200, 201].includes(result.status) && result.body.contact?._id === contact._id) &&
    await Folder.countDocuments({ userId: owner.userId, implicit: true }) === 1 &&
    await Contact.countDocuments({ userId: owner.userId, clientId: directClientId }) === 1 && await interactionIsUnique(owner.userId, contact));
  const replay = await owner.post<ContactResponse>('/api/contacts', directPayload);
  check('direct replay returns the same capture rather than a conflict', replay.status === 200 && replay.body.created === false && replay.body.contact?._id === contact._id);
  check('direct replay leaves exactly one Contact and one off-event met interaction',
    await Contact.countDocuments({ userId: owner.userId, clientId: directClientId }) === 1 && await interactionIsUnique(owner.userId, contact));

  const publication = await owner.post<{ card?: MyCardDTO }>('/api/me/card', {
    enabled: true, displayName: 'QA No-event Owner', headline: 'QA no-event public introduction', revealPhone: false,
  }, 'PUT');
  const card = required(publication.body.card, 'dedicated fixture card');
  const cardPath = new URL(required(card.url, 'dedicated fixture card URL')).pathname;
  const match = /^\/c\/([A-Za-z0-9_-]{22})$/.exec(cardPath);
  if (publication.status !== 200 || !match) throw new Error('Dedicated fixture card publication did not return a stable card URL');
  state.cardToken = match[1]; state.publicURL = BASE + cardPath;
  await saveState(state);
  check('the no-event fixture publishes only its dedicated synthetic owner card',
    (await anonymous.fetch(`/api/card/${state.cardToken}`)).status === 200);

  const queuedPayload = { clientId: `no-event-${state.runId}-queued`, name: 'QA No Event Queued', withoutEvent: true, capturedVia: 'manual' };
  const synced = await owner.post<SyncResponse>('/api/contacts/sync', { contacts: [queuedPayload] });
  const queued = required(synced.body.saved?.find(row => row.clientId === queuedPayload.clientId), 'synced no-event contact');
  state.contactIds.push(queued._id);
  const syncReplay = await owner.post<SyncResponse>('/api/contacts/sync', { contacts: [queuedPayload] });
  const queuedResult = syncReplay.body.contacts?.find(row => row.clientId === queuedPayload.clientId);
  check('queued no-event capture derives the same implicit folder', synced.status === 200 && queued.folderId === ownerGeneral._id.toString());
  check('sync replay is idempotent for both capture and met interaction', syncReplay.status === 200 && queuedResult?.ok === true &&
    queuedResult.duplicate === true && queuedResult.id === queued._id &&
    await Contact.countDocuments({ userId: owner.userId, clientId: queuedPayload.clientId }) === 1 && await interactionIsUnique(owner.userId, queued));

  const eventId = new mongoose.Types.ObjectId();
  state.eventIds.push(eventId.toString());
  await saveState(state);
  await Event.create({ _id: eventId, title: 'QA No Event Name Collision Fixture', description: 'Synthetic diagnostic event',
    source: 'manual', sourceUrl: 'https://example.com/no-event-fixture', sourceEventId: `no-event-diag-${state.runId}`,
    createdByUserId: other.userId, visibility: 'private', category: ['Web/Mobile', 'Meetup'],
    format: 'offline', city: 'Bengaluru', venue: 'QA fixture venue', startDateTime: new Date(Date.now() + 86_400_000) });
  const manual = await other.post<FolderResponse>('/api/folders', {
    name: GENERAL_FOLDER_NAME, eventId: eventId.toString(), implicit: true, slug: GENERAL_FOLDER_SLUG, userId: owner.userId,
  });
  const manualFolder = required(manual.body.folder, 'manual same-name folder');
  state.folderIds.visitor.push(manualFolder._id);
  const storedManual = required(await Folder.findOne({ _id: manualFolder._id, userId: other.userId }).lean(), 'manual folder readback');
  check('client implicit/slug/owner fields cannot turn a real event folder into the reserved context', manual.status === 201 &&
    storedManual.implicit !== true && storedManual.slug !== GENERAL_FOLDER_SLUG && storedManual.eventId?.toString() === eventId.toString());

  const [crossScope, concurrent] = await Promise.all([
    other.post<ContactResponse>('/api/contacts', { ...directPayload, name: 'QA Other No Event', userId: owner.userId, implicit: true, slug: GENERAL_FOLDER_SLUG }),
    other.post<ContactResponse>('/api/contacts', { clientId: `no-event-${state.runId}-concurrent`, name: 'QA Concurrent No Event', withoutEvent: true }),
  ]);
  const otherContact = required(crossScope.body.contact, 'other-user no-event capture');
  const concurrentContact = required(concurrent.body.contact, 'concurrent no-event capture');
  state.contactIds.push(otherContact._id, concurrentContact._id);
  const otherGeneral = required(await Folder.findOne({ _id: otherContact.folderId, userId: other.userId }).lean(), 'other-user implicit folder');
  state.folderIds.visitor.push(otherGeneral._id.toString());
  await saveState(state);
  check('parallel off-event captures create exactly one implicit folder for their owner', crossScope.status === 201 && concurrent.status === 201 &&
    otherContact.folderId === concurrentContact.folderId && await Folder.countDocuments({ userId: other.userId, implicit: true }) === 1);
  check('same clientId across users cannot borrow the first user folder or Contact', otherContact._id !== contact._id &&
    otherContact.folderId !== contact.folderId && await Contact.countDocuments({ userId: other.userId, clientId: directClientId }) === 1);
  const unchangedManual = required(await Folder.findOne({ _id: manualFolder._id, userId: other.userId }).lean(), 'manual collision readback');
  check('a pre-existing same-name event folder is not adopted or repointed', otherGeneral._id.toString() !== manualFolder._id &&
    otherGeneral.eventId == null && unchangedManual.eventId?.toString() === eventId.toString() && unchangedManual.implicit !== true);

  const foreignPayload = { clientId: `no-event-${state.runId}-foreign`, name: 'QA Forbidden Folder', folderId: ownerGeneral._id.toString() };
  const foreign = await other.post('/api/contacts', foreignPayload);
  const foreignSync = await other.post<SyncResponse>('/api/contacts/sync', { contacts: [foreignPayload] });
  check('other-user folder capture is refused in both create and sync', foreign.status === 404 &&
    foreignSync.body.contacts?.[0]?.ok === false && foreignSync.body.contacts[0].permanent === true &&
    await Contact.countDocuments({ userId: other.userId, clientId: foreignPayload.clientId }) === 0);
  const ambiguous = await owner.post('/api/contacts', { ...foreignPayload, clientId: randomUUID(), withoutEvent: true });
  check('withoutEvent cannot be combined with a caller-chosen folder', ambiguous.status === 400);
  const crossedPatch = await other.post(`/api/folders/${ownerGeneral._id}`, { name: 'QA Unowned Rename' }, 'PATCH');
  check('implicit folder mutation remains scoped by owner', crossedPatch.status === 404);

  for (const body of [{ eventId: eventId.toString() }, { name: 'QA Converted Conference' }, { archived: true }, { implicit: false, slug: 'manual-folder' }]) {
    const response = await owner.post(`/api/folders/${ownerGeneral._id}`, body, 'PATCH');
    check('implicit folder refuses context conversion without changing it', response.status === 400);
  }
  const note = await owner.post(`/api/folders/${ownerGeneral._id}`, { note: 'QA private context note' }, 'PATCH');
  const finalGeneral = required(await Folder.findOne({ _id: ownerGeneral._id, userId: owner.userId }).lean(), 'final implicit folder');
  check('private notes remain editable while reserved context stays unchanged', note.status === 200 && finalGeneral.implicit === true &&
    finalGeneral.name === GENERAL_FOLDER_NAME && finalGeneral.slug === GENERAL_FOLDER_SLUG && finalGeneral.eventId == null && finalGeneral.archivedAt == null);
  check('off-event activity creates no Event document of its own', await Event.countDocuments({ sourceEventId: `no-event-diag-${state.runId}` }) === 1);

  const firstRepeatPlace = 'QA Named Repeat Event One';
  const secondRepeatPlace = 'QA Named Repeat Event Two';
  const renamed = await other.post<FolderResponse>(`/api/folders/${manualFolder._id}`, { name: firstRepeatPlace }, 'PATCH');
  if (renamed.status !== 200) throw new Error('Could not prepare the owned real repeat context');
  const secondRepeatFolder = await other.post<FolderResponse>('/api/folders', { name: secondRepeatPlace });
  if (secondRepeatFolder.status !== 201) throw new Error('Could not prepare the second owned repeat context');
  const secondFolder = required(secondRepeatFolder.body.folder, 'second real repeat folder');
  state.folderIds.visitor.push(secondFolder._id);
  await saveState(state);
  const repeatSlug = `no-event-repeat-${state.runId}`;
  const repeatKey = `li:${repeatSlug}`;
  const repeatIdentity = { name: 'QA General And Event Person', linkedin: `https://www.linkedin.com/in/${repeatSlug}` };
  const generalMeeting = await other.post<ContactResponse>('/api/contacts', {
    ...repeatIdentity, clientId: `no-event-${state.runId}-repeat-general`, withoutEvent: true,
  });
  const firstRealMeeting = await other.post<ContactResponse>('/api/contacts', {
    ...repeatIdentity, clientId: `no-event-${state.runId}-repeat-first`, folderId: manualFolder._id,
  });
  const generalCapture = required(generalMeeting.body.contact, 'general repeat fixture capture');
  const firstRealCapture = required(firstRealMeeting.body.contact, 'first real repeat fixture capture');
  state.contactIds.push(generalCapture._id, firstRealCapture._id);
  await saveState(state);
  const identityRows = await Contact.find({ userId: other.userId, _id: { $in: [generalCapture._id, firstRealCapture._id] } })
    .select('personId contactKey').lean();
  check('general and named-event captures resolve the same LinkedIn person', generalMeeting.status === 201 && firstRealMeeting.status === 201 &&
    generalCapture.contactKey === repeatKey && firstRealCapture.contactKey === repeatKey && identityRows.length === 2 &&
    Boolean(identityRows[0].personId) && identityRows[0].personId?.toString() === identityRows[1].personId?.toString());
  const firstRepeat = await other.json<RepeatResponse>('/api/phase6/repeat-connections');
  check('general plus one real event is not reported as two events by phase6', firstRepeat.status === 200 &&
    Array.isArray(firstRepeat.body.repeatConnections) && !firstRepeat.body.repeatConnections.some(row => row.contactKey === repeatKey));

  const secondRealMeeting = await other.post<ContactResponse>('/api/contacts', {
    ...repeatIdentity, clientId: `no-event-${state.runId}-repeat-second`, folderId: secondFolder._id,
  });
  const secondRealCapture = required(secondRealMeeting.body.contact, 'second real repeat fixture capture');
  state.contactIds.push(secondRealCapture._id);
  await saveState(state);
  const repeated = await other.json<RepeatResponse>('/api/phase6/repeat-connections');
  const repeat = repeated.body.repeatConnections?.find(row => row.contactKey === repeatKey);
  check('phase6 counts exactly the two real contexts after a third general encounter', secondRealMeeting.status === 201 && repeated.status === 200 &&
    repeat?.eventCount === 2 && JSON.stringify([...(repeat?.eventIds ?? [])].sort()) === JSON.stringify([eventId.toString(), secondFolder._id].sort()));
  check('phase6 repeat places omit the general context', Boolean(repeat) &&
    JSON.stringify([...(repeat?.places ?? [])].sort()) === JSON.stringify([firstRepeatPlace, secondRepeatPlace].sort()) &&
    !repeat?.places?.includes(GENERAL_FOLDER_NAME));
  const ownerRepeats = await owner.json<RepeatResponse>('/api/phase6/repeat-connections');
  check('phase6 repeat results do not borrow another user LinkedIn person', ownerRepeats.status === 200 &&
    Array.isArray(ownerRepeats.body.repeatConnections) && !ownerRepeats.body.repeatConnections.some(row => row.contactKey === repeatKey));

  state.ownerCookies = owner.cookies(); state.visitorCookies = other.cookies();
  await saveState(state);
}

async function main() {
  const modes = Number(RUN) + Number(CLEANUP) + Number(VERIFY_ONLY);
  if (modes > 1 || (KEEP && !RUN)) throw new Error('Choose one live mode: --run [--keep], --cleanup, or --verify-server-only');
  if (!modes) {
    console.log('Plan only: no database connection, network request or fixture write.');
    console.log('After restarting the local server with Folder.implicit and matching isolated database:');
    console.log('  npx tsx scripts/diag-no-event-capture.ts --run --keep');
    console.log('Cleanup only these dedicated fixtures: npx tsx scripts/diag-no-event-capture.ts --cleanup');
    console.log('Requires PULSEBLR_BASE_URL=http://localhost:<port>, MONGODB_URI selecting pulseblr_hobnob_*, and local DEV_LOGIN=true.');
    return;
  }

  const origin = new URL(BASE);
  if (origin.hostname !== 'localhost' || origin.protocol !== 'http:' || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash) {
    throw new Error('Diagnostic requires a plain HTTP localhost base URL');
  }
  const uri = required(process.env.MONGODB_URI, 'isolated MONGODB_URI');
  const database = decodeURIComponent(new URL(uri).pathname.slice(1));
  if (!/^pulseblr_hobnob_[a-zA-Z0-9_]+$/.test(database)) throw new Error('Refusing a database outside pulseblr_hobnob_*');
  const previous = await readState(database);
  if (!CLEANUP) await verifyServerDatabase();
  if (VERIFY_ONLY) return;
  if (CLEANUP && !previous) { console.log('No recorded no-event fixture; no rows were touched.'); return; }
  await mongoose.connect(uri);
  if (mongoose.connection.name !== database) throw new Error('Connected database differs from the isolated URI marker');
  if (CLEANUP) {
    await purge(previous); await unlink(STATE_PATH).catch(() => undefined); await mongoose.disconnect(); return;
  }
  const state: FixtureState = { marker: 'pulseblr-no-event-fixture', runId: randomUUID(), database, baseURL: BASE,
    userIds: USER_IDS, ownerCookies: [], visitorCookies: [], contactIds: [], publicURL: '', cardToken: '',
    folderIds: { owner: [], visitor: [] }, eventIds: [] };
  let retained = false;
  try {
    await purge(previous);
    await saveState(state);
    console.log(`No-event capture diagnostic: ${BASE}, isolated database ${database}`);
    await exercise(state);
    check('all planned no-event capture scenarios completed', true);
    if (KEEP && results.every(result => result.passed)) {
      retained = true;
      console.log(`Dedicated synthetic fixture retained at ${STATE_PATH}; cookies are not printed.`);
    }
  } catch (error) {
    check('all planned no-event capture scenarios completed', false);
    throw error;
  } finally {
    if (!retained) { await purge(state); await unlink(STATE_PATH).catch(() => undefined); }
    await mkdir(dirname(REPORT_PATH), { recursive: true });
    await writeFile(REPORT_PATH, JSON.stringify({ database, baseURL: BASE, executedAt: new Date().toISOString(),
      retainedFixture: retained, checks: results, passed: results.filter(result => result.passed).length,
      failed: results.filter(result => !result.passed).length, safety: 'Fresh database/API canary before sign-in; exact dedicated identity cleanup; cookies stay in OS temp' }, null, 2));
    await mongoose.disconnect();
    console.log(`${results.filter(result => result.passed).length}/${results.length} checks passed.`);
    if (results.some(result => !result.passed)) process.exitCode = 1;
  }
}

main().catch(async error => {
  console.error(error instanceof Error ? error.message : 'No-event capture diagnostic failed');
  await mongoose.disconnect();
  process.exitCode = 1;
});
