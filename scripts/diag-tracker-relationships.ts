import './load-env';
import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import Contact from '../lib/models/Contact';
import Folder from '../lib/models/Folder';
import Person from '../lib/models/Person';
import Interaction from '../lib/models/Interaction';
import TrackerEntry from '../lib/models/TrackerEntry';
import User, { newCardProfileId } from '../lib/models/User';
import Event from '../lib/models/Event';
import { publicEventScope } from '../lib/events/query';
import { getTrackerRelationships } from '../lib/tracker/relationships';
import type { TrackerRelationships } from '../lib/tracker/relationship-summary';

const BASE = process.env.PULSEBLR_BASE_URL || 'http://localhost:3207';
const EMAILS = ['tracker-relationships-a@pulseblr.test', 'tracker-relationships-b@pulseblr.test'] as const;
const USER_IDS = EMAILS.map(email => `devlogin:${email}`);
const MARKER = 'tracker-relationships-diag-';
const eventIds: string[] = [];
const results: Array<{ label: string; passed: boolean }> = [];
interface ReadTracker { entries: Array<{ _id: string; eventId: { _id: string; title: string } | null }>; relationships: TrackerRelationships | null }
interface Capture { _id: string; personId?: string }
function need<T>(value: T | null | undefined, label: string): T {
  if (value == null) throw new Error(`Missing ${label}`);
  return value;
}
function check(label: string, passed: boolean) {
  results.push({ label, passed });
  console.log(`${passed ? 'PASS' : 'FAIL'} ${label}`);
  if (!passed) throw new Error(label);
}
class Session {
  private jar = new Map<string, string>();
  userId = '';
  async fetch(path: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    if (this.jar.size) headers.set('Cookie', [...this.jar].map(([key, value]) => `${key}=${value}`).join('; '));
    const response = await fetch(BASE + path, { ...init, headers, redirect: 'manual', signal: AbortSignal.timeout(60_000) });
    for (const line of response.headers.getSetCookie()) {
      const pair = line.split(';')[0]; const separator = pair.indexOf('=');
      if (separator > 0) this.jar.set(pair.slice(0, separator), pair.slice(separator + 1));
    }
    return response;
  }
  async json<T>(path: string, init: RequestInit = {}) {
    const response = await this.fetch(path, init);
    return { status: response.status, body: await response.json() as T, response };
  }
  post<T>(path: string, body: unknown, method = 'POST') {
    return this.json<T>(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  }
  async login(email: typeof EMAILS[number]) {
    const csrf = await this.json<{ csrfToken: string }>('/api/auth/csrf');
    await this.fetch('/api/auth/callback/dev-login', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ email, csrfToken: csrf.body.csrfToken, callbackUrl: BASE, json: 'true' }).toString() });
    this.userId = (await this.json<{ user?: { id?: string } }>('/api/auth/session')).body.user?.id ?? '';
    if (this.userId !== `devlogin:${email}`) throw new Error('Dedicated dev-login failed');
    return this;
  }
}
async function guard() {
  const code = await new Promise<number>((resolve, reject) => {
    const child = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/diag-hobnob-people.ts', '--verify-server-only'], {
      cwd: process.cwd(), env: { ...process.env, PULSEBLR_BASE_URL: BASE }, stdio: 'inherit', windowsHide: true,
    });
    child.once('error', reject); child.once('close', code => resolve(code ?? 1));
  });
  if (code) throw new Error('Database/API pairing guard refused this run');
}
async function purge() {
  const scope = { userId: { $in: USER_IDS } };
  await Promise.all([Contact.deleteMany(scope), Folder.deleteMany(scope), Person.deleteMany(scope),
    Interaction.deleteMany(scope), TrackerEntry.deleteMany(scope), User.deleteMany({ googleId: { $in: USER_IDS } })]);
  if (eventIds.length) await Event.deleteMany({ _id: { $in: eventIds }, sourceEventId: { $regex: `^${MARKER}` } });
}
async function snapshot() {
  const scope = { userId: { $in: USER_IDS } };
  return JSON.stringify(await Promise.all([Folder.find(scope).sort({ _id: 1 }).lean(),
    TrackerEntry.find(scope).sort({ _id: 1 }).lean(), Contact.find(scope).sort({ _id: 1 }).lean(),
    Person.find(scope).sort({ _id: 1 }).lean(), Interaction.find(scope).sort({ _id: 1 }).lean()]));
}
async function exercise() {
  const a = await new Session().login(EMAILS[0]);
  const b = await new Session().login(EMAILS[1]);
  check('anonymous Tracker read is refused before relationship loading', (await new Session().fetch('/api/tracker')).status === 401);
  const contexts = await Event.find(publicEventScope(null)).sort({ startDateTime: 1 }).limit(2).select('title').lean();
  if (contexts.length !== 2) throw new Error('Requires two existing imported public Events; no source events are modified');
  const [firstEvent, secondEvent] = contexts.map(event => String(event._id));
  const track = async (session: Session, eventId: string) => {
    const created = await session.post<{ _id: string }>('/api/tracker', { eventId, status: 'Interested' });
    if (created.status !== 201) throw new Error(`Tracker creation failed (${created.status})`);
    const confirmed = await session.post<{ folder?: { _id: string } }>(`/api/tracker/${created.body._id}`, { status: 'Confirmed' }, 'PUT');
    if (confirmed.status !== 200) throw new Error(`Confirmation failed (${confirmed.status})`);
    return { entryId: created.body._id, folderId: need(confirmed.body.folder, 'confirmed folder')._id };
  };
  const first = await track(a, firstEvent); const second = await track(a, secondEvent);
  const other = await track(b, firstEvent);
  const capture = async (session: Session, fields: Record<string, unknown>) => {
    const result = await session.post<{ contact?: Capture }>('/api/contacts', { clientId: randomUUID(), ...fields });
    if (![200, 201].includes(result.status)) throw new Error(`Capture failed (${result.status})`);
    return { ...result, contact: need(result.body.contact, 'captured contact') };
  };
  const read = async (session = a) => {
    const result = await session.json<ReadTracker>('/api/tracker');
    if (result.status !== 200 || !result.body.relationships) throw new Error(`Tracker read failed (${result.status})`);
    return { ...result, relationships: result.body.relationships };
  };
  const due = new Date(Date.now() - 86_400_000).toISOString();
  const sourceProfileId = newCardProfileId(); const clientId = randomUUID();
  const cardFields = { clientId, name: 'Tracker card person', folderId: first.folderId, sourceProfileId,
    linkedin: 'https://www.linkedin.com/in/tracker-relationships-card', capturedVia: 'card-page', followUpAt: due };
  const card = await capture(a, cardFields);
  const replay = await capture(a, cardFields);
  check('reviewed card capture replay returns the same saved Contact', replay.status === 200 && replay.contact._id === card.contact._id);
  await capture(a, { name: 'Tracker card person at another event', folderId: second.folderId, sourceProfileId });
  let loaded = await read();
  check('card and QR encounters count one canonical person across two real tracked events', loaded.relationships.peopleCount === 1
    && loaded.relationships.events[firstEvent]?.peopleCount === 1 && loaded.relationships.events[secondEvent]?.peopleCount === 1);
  const connections = [
    { name: 'Prior LinkedIn encounter', linkedin: 'linkedin.com/in/tracker-relationships-card' },
    { name: 'Tracker legacy follow-up', followUpAt: due, followedUp: false },
    { name: 'Migrated display spelling', followUpAt: due, followedUp: false },
  ];
  await a.post(`/api/tracker/${first.entryId}`, { connections }, 'PUT');
  await capture(a, { clientId: `migrated:${first.entryId}:2`, name: 'Migrated card encounter', sourceProfileId, folderId: first.folderId });
  loaded = await read();
  check('legacy alias joins its Person and deterministic migration overlap is suppressed', loaded.relationships.peopleCount === 2
    && loaded.relationships.events[firstEvent]?.peopleCount === 2);
  await capture(a, { name: 'Outside an event', withoutEvent: true, sourceProfileId: newCardProfileId() });
  const foreignContact = await capture(b, { name: 'Other recipient card', folderId: other.folderId, sourceProfileId, followUpAt: due });
  check('no-event captures and another recipient do not change tracked-event totals', (await read()).relationships.peopleCount === 2
    && (await read(b)).relationships.peopleCount === 1);
  const beforeReads = await snapshot();
  const fresh = await read(); const reloaded = await read();
  check('reloaded Confirmed entries resolve durable owned folder IDs', fresh.relationships.events[firstEvent]?.folderId === first.folderId
    && reloaded.relationships.events[secondEvent]?.folderId === second.folderId && first.folderId !== firstEvent
    && second.folderId !== secondEvent && fresh.relationships.events[firstEvent]?.folderId !== other.folderId);
  check('private Tracker response is no-store', /private/.test(fresh.response.headers.get('cache-control') ?? '')
    && /no-store/.test(fresh.response.headers.get('cache-control') ?? ''));
  check('browsing and reloading Tracker writes no folders, contacts, people or tracker state', beforeReads === await snapshot());
  const followUps = await a.json<{ followUps: Array<{ source: string; contactId?: string; trackerEntryId?: string; connection: { name: string } }> }>('/api/phase6/follow-ups');
  check('overdue strip source contains Contact plus legacy reminder without migrated duplicate', followUps.status === 200
    && followUps.body.followUps.length === 2 && followUps.body.followUps.some(item => item.contactId === card.contact._id)
    && followUps.body.followUps.some(item => item.trackerEntryId === first.entryId && item.connection.name === connections[1].name));
  const duePersonId = String(need(await Contact.findOne({ _id: card.contact._id, userId: a.userId }).lean(), 'due Contact').personId);
  const beforeDonePerson = await a.json<{ person: { nextActionAt: string | null } }>(`/api/people/${duePersonId}`);
  const beforeDonePeople = await a.json<{ people: Array<{ _id: string }> }>('/api/people?followUpDue=true');
  check('Contact completion fixture has exactly one due encounter and appears in People follow-ups',
    await Contact.countDocuments({ userId: a.userId, personId: duePersonId, followUpAt: { $ne: null }, followedUp: { $ne: true } }) === 1
    && beforeDonePerson.status === 200 && beforeDonePerson.body.person.nextActionAt !== null
    && beforeDonePeople.body.people.some(person => person._id === duePersonId));
  const metBeforeDone = await Interaction.countDocuments({ userId: a.userId, contactId: card.contact._id, kind: 'met' });
  const doneContact = await a.post('/api/phase6/follow-ups', { contactId: card.contact._id });
  const afterDonePerson = await a.json<{ person: { nextActionAt: string | null } }>(`/api/people/${duePersonId}`);
  const afterDonePeople = await a.json<{ people: Array<{ _id: string }> }>('/api/people?followUpDue=true');
  check('Contact Done clears Person.nextActionAt and removes the person from the People follow-up filter',
    afterDonePerson.status === 200 && afterDonePerson.body.person.nextActionAt === null
    && afterDonePeople.status === 200 && !afterDonePeople.body.people.some(person => person._id === duePersonId));
  const repeatedDone = await a.post('/api/phase6/follow-ups', { contactId: card.contact._id });
  check('repeated Contact Done stays complete without adding a met interaction', repeatedDone.status === 200
    && metBeforeDone === 1
    && await Interaction.countDocuments({ userId: a.userId, contactId: card.contact._id, kind: 'met' }) === metBeforeDone
    && (await a.json<{ person: { nextActionAt: string | null } }>(`/api/people/${duePersonId}`)).body.person.nextActionAt === null);
  const doneLegacy = await a.post('/api/phase6/follow-ups', { trackerEntryId: first.entryId, connectionName: connections[1].name });
  check('Contact and legacy Done payloads persist completion to their correct stores', doneContact.status === 200 && doneLegacy.status === 200
    && (await Contact.findOne({ _id: card.contact._id, userId: a.userId }).lean())?.followedUp === true
    && (await TrackerEntry.findOne({ _id: first.entryId, userId: a.userId }).lean())?.connections[1]?.followedUp === true
    && (await Contact.findOne({ _id: foreignContact.contact._id, userId: b.userId }).lean())?.followedUp === false);
  check('completed reminders leave the overdue source', (await a.json<{ followUps: unknown[] }>('/api/phase6/follow-ups')).body.followUps.length === 0);
  const mergedCapture = await capture(a, { name: 'Explicitly merged capture', folderId: second.folderId, sourceProfileId: newCardProfileId() });
  const winnerId = String(need(await Contact.findOne({ _id: card.contact._id, userId: a.userId }).lean(), 'winner capture').personId);
  const loserId = String(need(await Contact.findOne({ _id: mergedCapture.contact._id, userId: a.userId }).lean(), 'loser capture').personId);
  const merged = await a.post('/api/people/merge', { action: 'merge', winnerId, loserId });
  if (merged.status !== 200) throw new Error(`Fixture merge failed (${merged.status})`);
  await Contact.updateOne({ userId: a.userId, _id: mergedCapture.contact._id }, { $set: { personId: loserId } });
  await Interaction.updateOne({ userId: a.userId, contactId: mergedCapture.contact._id, kind: 'met' }, { $set: { personId: loserId } });
  const beforeCanonicalRead = await snapshot();
  check('read-only summary follows a merged tombstone for both Contact and met interaction', (await read()).relationships.peopleCount === 2);
  check('canonical Tracker reads do not repair or mutate saved captures', beforeCanonicalRead === await snapshot());
  const prunedEventId = new mongoose.Types.ObjectId();
  const pruned = await TrackerEntry.create({ userId: a.userId, eventId: prunedEventId, status: 'Attended', connections: [{ name: 'Pruned legacy' }] });
  const prunedFolder = await Folder.create({ userId: a.userId, name: 'Tracker diagnostic pruned context', eventId: prunedEventId });
  await capture(a, { name: 'Pruned context person', folderId: String(prunedFolder._id), sourceProfileId: newCardProfileId() });
  const hidden = await Event.create({ title: 'PRIVATE tracker diagnostic context', description: 'Synthetic hidden visibility control',
    createdByUserId: b.userId, visibility: 'private', source: 'manual', sourceUrl: 'https://example.invalid/tracker-relationships',
    sourceEventId: `${MARKER}${randomUUID()}`, category: ['Web/Mobile'], format: 'offline', city: 'Bengaluru', startDateTime: new Date() });
  eventIds.push(String(hidden._id));
  const hiddenEntry = await TrackerEntry.create({ userId: a.userId, eventId: hidden._id, connections: [{ name: 'Hidden legacy' }] });
  loaded = await read();
  check('pruned and hidden events remain null and do not inflate the visible Tracker summary', loaded.relationships.peopleCount === 2
    && loaded.body.entries.find(entry => entry._id === String(pruned._id))?.eventId === null
    && loaded.body.entries.find(entry => entry._id === String(hiddenEntry._id))?.eventId === null
    && !loaded.relationships.events[String(prunedEventId)] && !loaded.relationships.events[String(hidden._id)]
    && !JSON.stringify(loaded.body).includes(hidden.title));
  check('pruned event capture history stays available through owned People recall', (await a.json<{ total: number }>(`/api/people?folderId=${prunedFolder._id}`)).body.total === 1);
  const entries = await TrackerEntry.find({ userId: a.userId, eventId: { $in: [firstEvent, secondEvent] } }).lean();
  const queries: string[] = [];
  mongoose.set('debug', (collection: string, method: string) => { queries.push(`${collection}.${method}`); });
  try { await getTrackerRelationships(a.userId, entries); } finally { mongoose.set('debug', false); }
  check('relationship join uses five batched read queries with no per-person tombstone query or writes', queries.length === 5 && queries.every(query => query.endsWith('.find')));
  return contexts.map(event => ({ eventId: String(event._id), title: event.title }));
}
async function main() {
  if (!process.argv.includes('--run')) { console.log('Plan only. Use --run against the paired pulseblr_hobnob_* localhost server. Cleans only two exact dedicated actors and marked private fixture Events.'); return; }
  const origin = new URL(BASE); const uri = need(process.env.MONGODB_URI, 'isolated database URI');
  const database = decodeURIComponent(new URL(uri).pathname.slice(1));
  if (origin.protocol !== 'http:' || origin.hostname !== 'localhost' || origin.username || origin.password || origin.pathname !== '/'
    || origin.search || origin.hash || !/^pulseblr_hobnob_[a-zA-Z0-9_]+$/.test(database)) throw new Error('Refusing a non-isolated fixture target');
  await guard();
  await mongoose.connect(uri);
  let passed = false; let contexts: Array<{ eventId: string; title: string }> = [];
  try { await purge(); contexts = await exercise(); passed = true; }
  finally {
    await purge();
    const scope = { userId: { $in: USER_IDS } };
    const remaining = await Promise.all([Contact.countDocuments(scope), Folder.countDocuments(scope), Person.countDocuments(scope),
      Interaction.countDocuments(scope), TrackerEntry.countDocuments(scope), User.countDocuments({ googleId: { $in: USER_IDS } })]);
    check('dedicated actors are cleaned and imported public Events are retained', remaining.every(count => count === 0)
      && await Event.countDocuments({ _id: { $in: contexts.map(event => event.eventId) } }) === contexts.length);
    await mongoose.disconnect();
    const directory = join(process.cwd(), 'docs/verification/people-engagement'); await mkdir(directory, { recursive: true });
    await writeFile(join(directory, 'tracker-relationships.json'), JSON.stringify({ passed: passed && results.every(result => result.passed),
      database, scope: 'Two exact synthetic actors, two pre-existing public event contexts, one marked private Event; no imported event edits or deletes. Pruned/hidden events are excluded from the visible Tracker summary; capture history remains in People.', contexts, results }, null, 2) + '\n');
  }
  console.log(`${results.length}/${results.length} Tracker relationship checks passed`);
}
main().catch(async error => { console.error(error instanceof Error ? error.message : 'Tracker diagnostic failed'); await mongoose.disconnect(); process.exitCode = 1; });
