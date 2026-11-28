import './load-env';
import mongoose from 'mongoose';
import { spawn } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import Contact from '../lib/models/Contact';
import Folder from '../lib/models/Folder';
import Person from '../lib/models/Person';
import Interaction from '../lib/models/Interaction';
import TrackerEntry from '../lib/models/TrackerEntry';
import User from '../lib/models/User';
import Event from '../lib/models/Event';
import { publicEventScope } from '../lib/events/query';
import { publicCardToContactFields } from '../lib/cards/to-contact';
import type { ContactDTO, FolderDTO, MyCardDTO, PublicCardDTO } from '../lib/contacts/types';
import type { PersonDTO } from '../lib/person-types';
import type { TrackerRelationships } from '../lib/tracker/relationship-summary';

const DATABASE = 'pulseblr_hobnob_20261027';
const BASE = process.env.PULSEBLR_BASE_URL || 'http://localhost:3207';
const REVIEW_EMAIL = 'local-review@pulseblr.test';
const REVIEW_ID = `devlogin:${REVIEW_EMAIL}`;
const PUBLISHER_EMAIL = 'workspace-review-publisher@pulseblr.test';
const PUBLISHER_ID = `devlogin:${PUBLISHER_EMAIL}`;
const EVENTS = { react: '6addb45ce5b176187cb4b860', agentic: '6ad5cf28dbec857d6821d2b3' } as const;
const CLIENTS = { alexReact: 'workspace-review:alex:react', alexAgentic: 'workspace-review:alex:agentic',
  sam: 'workspace-review:sam:agentic', guest: 'workspace-review:guest:none', disposable: 'workspace-review:disposable:done' } as const;
const MARKER = 'pulseblr-combined-workspace-review-v1';
const STATE_PATH = join(process.env.TEMP || tmpdir(), 'pulseblr-combined-workspace-review.json');
const REPORT_PATH = resolve('docs/verification/combined-workspace/real-data-flow.json');
const KEEP = process.argv.includes('--seed-review');
const RUN = process.argv.includes('--run');
const CLEANUP = process.argv.includes('--cleanup');
const PHOTO = 'https://api.dicebear.com/9.x/initials/svg?seed=Preview%20Alex';
const PRIVATE_PHONE = '+919876500123';
const TRACKER_NOTE = 'Preview: combined workspace review using real public event contexts.';
const BIOS = { react: 'Preview: AI engineer discussing React state boundaries and developer tools.',
  agentic: 'Preview: AI engineer sharing agent evaluation and observability ideas.' };
const checks: Array<{ name: string; passed: boolean; detail?: string }> = [];

interface State {
  marker: typeof MARKER; database: string; baseURL: string; eventIds: string[];
  createdFolders: Array<{ id: string; name: string }>;
  createdTrackers: string[];
  changedTrackers: Array<{ id: string; previousStatus: string; preparedAt: string }>;
  captures: Array<{ clientId: string; contactId: string; personId: string; folderId: string }>;
}
interface ContactResponse { contact?: ContactDTO; created?: boolean }
interface PeopleResponse { people: PersonDTO[]; total: number }
interface FollowUp { source: string; contactId?: string }
interface TrackerRow { _id: string; status: string; eventId: { _id: string } | null }
interface TrackerResponse { entries: TrackerRow[]; relationships: TrackerRelationships | null }

function check(name: string, passed: boolean, detail?: string) {
  checks.push({ name, passed, ...(detail ? { detail } : {}) });
  console.log(`${passed ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
}
function needed<T>(value: T | undefined | null, name: string): T {
  if (value == null) throw new Error(`Missing ${name}`);
  return value;
}

class Session {
  private cookies = new Map<string, string>();
  async fetch(path: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    if (this.cookies.size) headers.set('Cookie', [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; '));
    const response = await fetch(BASE + path, { ...init, headers, redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(90_000) });
    for (const line of response.headers.getSetCookie()) {
      const pair = line.split(';')[0], separator = pair.indexOf('=');
      if (separator > 0) this.cookies.set(pair.slice(0, separator), pair.slice(separator + 1));
    }
    return response;
  }
  async json<T>(path: string, init: RequestInit = {}) {
    const response = await this.fetch(path, init);
    return { status: response.status, body: await response.json() as T };
  }
  post<T>(path: string, body: unknown, method = 'POST') {
    return this.json<T>(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  }
  async signIn(email: string) {
    const csrf = await this.json<{ csrfToken: string }>('/api/auth/csrf');
    await this.fetch('/api/auth/callback/dev-login', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ email, csrfToken: csrf.body.csrfToken, callbackUrl: BASE, json: 'true' }).toString() });
    const result = await this.json<{ user?: { id?: string } }>('/api/auth/session');
    if (result.body.user?.id !== `devlogin:${email}`) throw new Error('Exact preview account sign-in failed');
    return this;
  }
}

async function serverCanary() {
  const code = await new Promise<number>((accept, reject) => {
    const child = spawn(process.execPath, [resolve('node_modules/tsx/dist/cli.mjs'),
      resolve('scripts/diag-hobnob-people.ts'), '--verify-server-only'], {
      cwd: process.cwd(), env: { ...process.env, PULSEBLR_BASE_URL: BASE }, stdio: 'inherit', windowsHide: true,
    });
    child.once('error', reject);
    child.once('exit', result => accept(result ?? 1));
  });
  check('fresh existing server canary succeeds before preview sign-in and writes', code === 0);
  if (code) throw new Error('Database/server canary failed');
}

async function loadState(): Promise<State> {
  try {
    const state = JSON.parse(await readFile(STATE_PATH, 'utf8')) as State;
    if (state.marker !== MARKER || state.database !== DATABASE || state.baseURL !== BASE ||
      JSON.stringify(state.eventIds) !== JSON.stringify(Object.values(EVENTS)) ||
      !Array.isArray(state.createdFolders) || !Array.isArray(state.createdTrackers) ||
      !Array.isArray(state.changedTrackers) || !Array.isArray(state.captures) ||
      state.captures.some(row => !Object.values(CLIENTS).includes(row.clientId as typeof CLIENTS[keyof typeof CLIENTS]))) {
      throw new Error('Preview state does not match this diagnostic');
    }
    return state;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return { marker: MARKER, database: DATABASE, baseURL: BASE, eventIds: Object.values(EVENTS),
      createdFolders: [], createdTrackers: [], changedTrackers: [], captures: [] };
  }
}
async function saveState(state: State) {
  await writeFile(STATE_PATH, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
}

async function prepare(session: Session, eventId: string, state?: State): Promise<FolderDTO> {
  const result = await session.post<{ folder?: { _id: string; eventId: string }; created?: boolean }>('/api/folders/for-event', { eventId, confirm: true });
  if (![200, 201].includes(result.status)) throw new Error('Preview event folder preparation failed');
  const id = needed(result.body.folder?._id, 'prepared event folder');
  const folder = needed(await Folder.findById(id).lean(), 'stored event folder');
  if (state && result.body.created && !state.createdFolders.some(item => item.id === id)) {
    state.createdFolders.push({ id, name: folder.name });
    await saveState(state);
  }
  return { ...folder, _id: id, eventId: String(folder.eventId) } as unknown as FolderDTO;
}

async function capture(session: Session, state: State, payload: Record<string, unknown>) {
  const clientId = needed(typeof payload.clientId === 'string' ? payload.clientId : undefined, 'deterministic capture ID');
  if (!Object.values(CLIENTS).includes(clientId as typeof CLIENTS[keyof typeof CLIENTS])) throw new Error('Capture ID is outside the exact Preview allowlist');
  const result = await session.post<ContactResponse>('/api/contacts', payload);
  const contact = needed(result.body.contact, 'preview capture');
  if (![200, 201].includes(result.status)) throw new Error('Preview capture was refused');
  const stored = needed(await Contact.findOne({ _id: contact._id, userId: REVIEW_ID, clientId }).select('personId').lean(), 'owned preview capture');
  state.captures = state.captures.filter(item => item.clientId !== payload.clientId);
  state.captures.push({ clientId: contact.clientId, contactId: contact._id,
    personId: String(stored.personId), folderId: contact.folderId });
  await saveState(state);
  return contact;
}

async function ensureTracker(session: Session, eventId: string, state: State) {
  let existing = await TrackerEntry.findOne({ userId: REVIEW_ID, eventId });
  if (!existing) {
    const created = await session.post<{ _id?: string }>('/api/tracker', { eventId, status: 'Confirmed', notes: TRACKER_NOTE });
    if (created.status !== 201) throw new Error('Preview tracker creation failed');
    const id = needed(created.body._id, 'preview tracker ID');
    state.createdTrackers.push(id);
    await saveState(state);
    existing = needed(await TrackerEntry.findOne({ _id: id, userId: REVIEW_ID }), 'created tracker');
  }
  if (existing.status !== 'Confirmed' && existing.status !== 'Attended') {
    const previousStatus = existing.status;
    const result = await session.post<{ updatedAt?: string }>(`/api/tracker/${existing._id}`, { status: 'Confirmed' }, 'PUT');
    if (result.status !== 200) throw new Error('Preview tracker confirmation failed');
    if (!state.createdTrackers.includes(String(existing._id)) && !state.changedTrackers.some(item => item.id === String(existing._id))) {
      state.changedTrackers.push({ id: String(existing._id), previousStatus, preparedAt: needed(result.body.updatedAt, 'tracker update timestamp') });
    }
    await saveState(state);
  }
}

function subset(people: PersonDTO[], known: Set<string>) { return people.map(person => person._id).filter(id => known.has(id)).sort(); }
function matches(actual: string[], expected: string[]) { return JSON.stringify([...actual].sort()) === JSON.stringify([...expected].sort()); }

async function cleanup(session: Session, state: State) {
  const rows = await Contact.find({ userId: REVIEW_ID, clientId: { $in: Object.values(CLIENTS) } }).select('_id').lean();
  for (const row of rows) {
    if ((await session.fetch(`/api/contacts/${row._id}`, { method: 'DELETE' })).status !== 200) throw new Error('Exact preview capture cleanup failed');
  }
  for (const id of state.createdTrackers) {
    await TrackerEntry.deleteOne({ _id: id, userId: REVIEW_ID, eventId: { $in: Object.values(EVENTS) },
      notes: TRACKER_NOTE, status: 'Confirmed', connections: { $size: 0 } });
  }
  for (const changed of state.changedTrackers) {
    await TrackerEntry.updateOne({ _id: changed.id, userId: REVIEW_ID, status: 'Confirmed', updatedAt: new Date(changed.preparedAt) },
      { $set: { status: changed.previousStatus } });
  }
  for (const folder of state.createdFolders) {
    if (await Contact.exists({ folderId: folder.id })) continue;
    await Folder.deleteOne({ _id: folder.id, userId: REVIEW_ID, name: folder.name, note: null,
      archivedAt: null, intakeEnabled: { $ne: true }, 'cardPresentation.enabled': { $ne: true } });
  }
  const publisherScope = { userId: PUBLISHER_ID };
  await Promise.all([Contact.deleteMany(publisherScope), Folder.deleteMany(publisherScope), Person.deleteMany(publisherScope),
    Interaction.deleteMany(publisherScope), TrackerEntry.deleteMany(publisherScope),
    User.deleteOne({ googleId: PUBLISHER_ID, email: PUBLISHER_EMAIL })]);
  return { previewContactsRemaining: await Contact.countDocuments({ userId: REVIEW_ID, clientId: { $in: Object.values(CLIENTS) } }),
    publisherAccountsRemaining: await User.countDocuments({ googleId: PUBLISHER_ID, email: PUBLISHER_EMAIL }) };
}

async function exercise(review: Session, publisher: Session, state: State) {
  const imported = await Event.find({ $and: [publicEventScope(null), { _id: { $in: Object.values(EVENTS) },
    source: { $ne: 'manual' }, createdByUserId: { $exists: false }, isTechEvent: true }] }).select('title').lean();
  check('both capture contexts are real imported public tech events', imported.length === 2);
  if (imported.length !== 2) throw new Error('Real event contexts are unavailable');
  const react = await prepare(review, EVENTS.react, state);
  const agentic = await prepare(review, EVENTS.agentic, state);
  check('review folders are explicitly bound to React and Agentic Mixer', react.eventId === EVENTS.react && agentic.eventId === EVENTS.agentic);
  await ensureTracker(review, EVENTS.react, state); await ensureTracker(review, EVENTS.agentic, state);
  const baselineTracker = await review.json<TrackerResponse>('/api/tracker');
  const baselineRelationships = needed(baselineTracker.body.relationships, 'baseline tracker relationships');
  const existingClients = new Set((await Contact.find({ userId: REVIEW_ID, clientId: { $in: Object.values(CLIENTS) } })
    .select('clientId').lean()).map(contact => contact.clientId));
  const expectedCounts = {
    react: (baselineRelationships.events[EVENTS.react]?.peopleCount ?? 0) + (existingClients.has(CLIENTS.alexReact) ? 0 : 1),
    agentic: (baselineRelationships.events[EVENTS.agentic]?.peopleCount ?? 0) +
      (existingClients.has(CLIENTS.alexAgentic) ? 0 : 1) + (existingClients.has(CLIENTS.sam) ? 0 : 1),
    all: baselineRelationships.peopleCount + (existingClients.has(CLIENTS.alexReact) || existingClients.has(CLIENTS.alexAgentic) ? 0 : 1) +
      (existingClients.has(CLIENTS.sam) ? 0 : 1),
  };
  const publisherReact = await prepare(publisher, EVENTS.react);
  const publisherAgentic = await prepare(publisher, EVENTS.agentic);
  const publication = await publisher.post<{ card?: MyCardDTO }>('/api/me/card', {
    enabled: true, displayName: 'Preview Alex', company: 'Preview Platform Lab', role: 'AI Engineer',
    headline: 'Preview profile for the combined workspace review.', photoUrl: PHOTO,
    email: 'alex@workspace-preview.invalid', phone: PRIVATE_PHONE, revealPhone: false,
    links: [{ label: 'Preview project', url: 'https://example.com/workspace-preview' }],
  }, 'PUT');
  const baseCard = needed(publication.body.card, 'publisher card');
  const token = needed(baseCard.url, 'publisher card URL').split('/').at(-1)!;
  const eventURLs: Record<string, string> = {};
  for (const [key, folder] of [['react', publisherReact], ['agentic', publisherAgentic]] as const) {
    const response = await publisher.post<{ card?: MyCardDTO }>('/api/me/card', { presentation: { folderId: folder._id,
      enabled: true, headline: BIOS[key], photoUrl: PHOTO, eventLabel: `Preview · ${key === 'react' ? 'React Meetup #109' : 'Agentic Mixer'}` } }, 'PUT');
    eventURLs[key] = needed(response.body.card?.presentations?.find(item => item.folderId === folder._id)?.url, 'published event URL');
  }
  const anonymous = new Session();
  const publicCards: Record<string, PublicCardDTO> = {};
  for (const key of ['react', 'agentic']) {
    const eventToken = needed(new URL(eventURLs[key]).searchParams.get('event'), 'event publication context');
    const response = await anonymous.json<{ card: PublicCardDTO }>(`/api/card/${token}?event=${encodeURIComponent(eventToken)}`);
    if (response.status !== 200) throw new Error('Preview public card is unavailable');
    publicCards[key] = response.body.card;
  }
  check('synthetic publisher has one stable public identity across both Preview introductions', !!publicCards.react.profileId &&
    publicCards.react.profileId === publicCards.agentic.profileId && publicCards.react.displayName === 'Preview Alex');
  check('hidden synthetic phone and publisher account email are absent from public cards',
    Object.values(publicCards).every(card => !JSON.stringify(card).includes(PRIVATE_PHONE) && !JSON.stringify(card).includes(PUBLISHER_EMAIL)));
  const alexReact = await capture(review, state, { ...publicCardToContactFields(publicCards.react), folderId: react._id,
    clientId: CLIENTS.alexReact, capturedVia: 'qr-url', rawPayload: eventURLs.react,
    note: 'Preview: workspacepreview React discussion about UI state boundaries.', tags: ['preview', 'ai engineering'] });
  const alexAgentic = await capture(review, state, { ...publicCardToContactFields(publicCards.agentic), folderId: agentic._id,
    clientId: CLIENTS.alexAgentic, capturedVia: 'qr-url', rawPayload: eventURLs.agentic,
    note: 'Preview: workspacepreview Agentic Mixer discussion about evaluation and observability.', tags: ['preview', 'ai engineering'] });
  const replay = await review.post<ContactResponse>('/api/contacts', { ...publicCardToContactFields(publicCards.react), folderId: react._id,
    clientId: CLIENTS.alexReact, capturedVia: 'qr-url', note: 'Preview: replay must not overwrite the first note.' });
  check('replayed capture returns one Contact and one met interaction', replay.status === 200 && replay.body.contact?._id === alexReact._id &&
    await Contact.countDocuments({ userId: REVIEW_ID, clientId: CLIENTS.alexReact }) === 1 &&
    await Interaction.countDocuments({ userId: REVIEW_ID, contactId: alexReact._id, kind: 'met' }) === 1);
  const alexRows = await Contact.find({ userId: REVIEW_ID, clientId: { $in: [CLIENTS.alexReact, CLIENTS.alexAgentic] } }).select('personId').lean();
  const alexPersonId = String(alexRows[0]?.personId);
  const alexPerson = await Person.findOne({ _id: alexPersonId, userId: REVIEW_ID }).lean();
  check('the same stable profile at two real events resolves to one Person with two events', alexRows.length === 2 &&
    alexRows.every(row => String(row.personId) === alexPersonId) && alexPerson?.eventCount === 2);
  check('both event snapshots preserve their published bio and label without the hidden phone', alexReact.cardSnapshot?.bio === BIOS.react &&
    alexAgentic.cardSnapshot?.bio === BIOS.agentic && alexReact.cardSnapshot?.eventLabel?.startsWith('Preview') === true &&
    alexAgentic.cardSnapshot?.eventLabel?.startsWith('Preview') === true && !alexReact.phone && !alexAgentic.phone);
  const sam = await capture(review, state, { clientId: CLIENTS.sam, name: 'Preview Sam', company: 'Preview Systems Lab', role: 'Platform Engineer',
    email: 'sam@workspace-preview.invalid', folderId: agentic._id, capturedVia: 'manual', tags: ['preview', 'evaluation'],
    note: 'Preview: workspacepreview previewevalneedle — send the agent evaluation checklist.',
    followUpAt: new Date(Date.now() - 86_400_000).toISOString() });
  const folderIdsBeforeGuest = new Set((await Folder.find({ userId: REVIEW_ID }).select('_id').lean()).map(folder => String(folder._id)));
  const guest = await capture(review, state, { clientId: CLIENTS.guest, name: 'Preview Coffee Guest', company: 'Preview Community',
    email: 'guest@workspace-preview.invalid', withoutEvent: true, capturedVia: 'manual', tags: ['preview'],
    note: 'Preview: workspacepreview — met over coffee outside an event.' });
  if (!folderIdsBeforeGuest.has(guest.folderId) && !state.createdFolders.some(folder => folder.id === guest.folderId)) {
    const folder = needed(await Folder.findById(guest.folderId).select('name').lean(), 'implicit preview folder');
    state.createdFolders.push({ id: guest.folderId, name: folder.name }); await saveState(state);
  }
  const samPersonId = needed(state.captures.find(row => row.clientId === CLIENTS.sam)?.personId, 'Sam Person ID');
  const guestPersonId = needed(state.captures.find(row => row.clientId === CLIENTS.guest)?.personId, 'guest Person ID');
  const known = new Set([alexPersonId, samPersonId, guestPersonId]);
  const [atReact, atAgentic, allPreview, noteSearch] = await Promise.all([
    review.json<PeopleResponse>(`/api/people?eventId=${EVENTS.react}&limit=200`),
    review.json<PeopleResponse>(`/api/people?eventId=${EVENTS.agentic}&limit=200`),
    review.json<PeopleResponse>('/api/people?q=workspacepreview&limit=200'),
    review.json<PeopleResponse>(`/api/people?eventId=${EVENTS.agentic}&q=previewevalneedle&limit=200`),
  ]);
  check('People at React contains only the expected seeded person', atReact.status === 200 && matches(subset(atReact.body.people, known), [alexPersonId]));
  check('People at Agentic Mixer contains both expected seeded people', atAgentic.status === 200 && matches(subset(atAgentic.body.people, known), [alexPersonId, samPersonId]));
  check('All people search recalls all three seeded humans', allPreview.status === 200 && matches(subset(allPreview.body.people, known), [...known]));
  check('private-note search intersects the selected real event', noteSearch.status === 200 && matches(subset(noteSearch.body.people, known), [samPersonId]));
  const guestPerson = await Person.findOne({ _id: guestPersonId, userId: REVIEW_ID }).select('eventCount').lean();
  const guestMet = await Interaction.findOne({ userId: REVIEW_ID, contactId: guest._id, kind: 'met' }).select('eventId').lean();
  check('no-event capture has no event and contributes zero to event counts', guestPerson?.eventCount === 0 && guestMet?.eventId == null &&
    (await Folder.findOne({ _id: guest.folderId, userId: REVIEW_ID }).select('implicit').lean())?.implicit === true);
  const tracker = await review.json<TrackerResponse>('/api/tracker');
  check('both real events are confirmed or attended in the review tracker', tracker.status === 200 && Object.values(EVENTS).every(id =>
    tracker.body.entries.some(entry => entry.eventId?._id === id && ['Confirmed', 'Attended'].includes(entry.status))));
  const beforeNoEvent = tracker.body.relationships;
  check('tracker canonical counts include two-event identity once and exclude the no-event guest', !!beforeNoEvent &&
    beforeNoEvent.events[EVENTS.react]?.peopleCount === expectedCounts.react && beforeNoEvent.events[EVENTS.agentic]?.peopleCount === expectedCounts.agentic &&
    beforeNoEvent.peopleCount === expectedCounts.all &&
    beforeNoEvent.events[EVENTS.react]?.folderId === react._id && beforeNoEvent.events[EVENTS.agentic]?.folderId === agentic._id &&
    await Person.countDocuments({ userId: REVIEW_ID, _id: { $in: [...known] } }) === 3);
  const disposable = await capture(review, state, { clientId: CLIENTS.disposable, name: 'Preview Disposable Follow-up',
    email: 'done@workspace-preview.invalid', withoutEvent: true, capturedVia: 'manual',
    note: 'Preview: disposable follow-up completion check.', followUpAt: new Date(Date.now() - 86_400_000).toISOString() });
  const withDisposable = await review.json<TrackerResponse>('/api/tracker');
  const beforeDone = await review.json<{ followUps: FollowUp[] }>('/api/phase6/follow-ups');
  const completed = await review.post<{ contact?: { followedUp?: boolean } }>('/api/phase6/follow-ups', { contactId: disposable._id });
  const afterDone = await review.json<{ followUps: FollowUp[] }>('/api/phase6/follow-ups');
  const removal = await review.fetch(`/api/contacts/${disposable._id}`, { method: 'DELETE' });
  state.captures = state.captures.filter(row => row.clientId !== CLIENTS.disposable); await saveState(state);
  check('Done completes only the disposable overdue follow-up and that capture is removed', beforeDone.body.followUps.some(row => row.contactId === disposable._id) &&
    completed.status === 200 && completed.body.contact?.followedUp === true && !afterDone.body.followUps.some(row => row.contactId === disposable._id) && removal.status === 200);
  check('one retained Preview follow-up remains overdue for review', afterDone.body.followUps.some(row => row.contactId === sam._id && row.source === 'contact'));
  const afterDisposable = await review.json<TrackerResponse>('/api/tracker');
  check('no-event disposable capture does not alter canonical tracker counts',
    JSON.stringify(withDisposable.body.relationships) === JSON.stringify(beforeNoEvent) &&
    JSON.stringify(afterDisposable.body.relationships) === JSON.stringify(beforeNoEvent));
  check('capturing a published profile never creates publisher contacts', await Contact.countDocuments({ userId: PUBLISHER_ID }) === 0);
  return { folders: { react: react._id, agentic: agentic._id, withoutEvent: guest.folderId },
    people: { alex: alexPersonId, sam: samPersonId, guest: guestPersonId }, pendingFollowUpContactId: sam._id,
    tracker: afterDisposable.body.relationships, sourceProfileId: publicCards.react.profileId,
    contextURLs: { react: `/?people.eventId=${EVENTS.react}#workspace-people`, agentic: `/?people.eventId=${EVENTS.agentic}#workspace-people` } };
}

async function unchangedMarkers() {
  const [contacts, unrelatedTrackers] = await Promise.all([
    Contact.find({ userId: REVIEW_ID, clientId: { $nin: Object.values(CLIENTS) } }).select('_id updatedAt').sort({ _id: 1 }).lean(),
    TrackerEntry.find({ userId: REVIEW_ID, eventId: { $nin: Object.values(EVENTS) } }).select('_id updatedAt').sort({ _id: 1 }).lean(),
  ]);
  return JSON.stringify({ contacts, unrelatedTrackers });
}

async function main() {
  if (!KEEP && !RUN && !CLEANUP) throw new Error('Choose --run, --seed-review, or --cleanup explicitly');
  const origin = new URL(BASE);
  if (origin.protocol !== 'http:' || origin.hostname !== 'localhost' || origin.username || origin.password || origin.pathname !== '/') throw new Error('Diagnostic requires HTTP localhost');
  const uri = needed(process.env.MONGODB_URI, 'isolated MONGODB_URI');
  if (decodeURIComponent(new URL(uri).pathname.slice(1)) !== DATABASE) throw new Error('Refusing a database outside the exact preview database');
  const state = await loadState();
  await serverCanary();
  await mongoose.connect(uri);
  if (mongoose.connection.name !== DATABASE) throw new Error('Connected database guard failed');
  const review = await new Session().signIn(REVIEW_EMAIL);
  const before = await unchangedMarkers();
  let seeded: Awaited<ReturnType<typeof exercise>> | undefined;
  let errorName: string | undefined;
  let cleanupResult: Awaited<ReturnType<typeof cleanup>> | undefined;
  try {
    if (CLEANUP) cleanupResult = await cleanup(review, state);
    else seeded = await exercise(review, await new Session().signIn(PUBLISHER_EMAIL), state);
  } catch (error) {
    errorName = error instanceof Error ? error.name : 'unknown';
    check('real-data preview flow completed without an unexpected exception', false, errorName);
  } finally {
    if (!KEEP && !CLEANUP) cleanupResult = await cleanup(review, state);
    check('unrelated review contacts and tracker entries retain their original update markers', await unchangedMarkers() === before);
    const report = { observedAt: new Date().toISOString(), mode: CLEANUP ? 'cleanup' : KEEP ? 'retained-review-preview' : 'verify-and-cleanup',
      database: DATABASE, localPreview: BASE, passed: checks.filter(item => item.passed).length,
      failed: checks.filter(item => !item.passed).length, checks, seeded, retainedCaptureIds: KEEP ? state.captures : [],
      cleanup: cleanupResult ?? { intentionallyRetainedWithSeedReview: true, disposableCaptureRemoved: true },
      boundaries: { sourceDatabaseOpened: false, importedEventWrites: false, existingPrivatePeopleCopied: false,
        realProfileDataUsed: false, previewLabels: true, reviewUserDeleted: false, cookiesOrCardTokensSaved: false },
      ...(errorName ? { errorName } : {}) };
    await mkdir(dirname(REPORT_PATH), { recursive: true });
    await writeFile(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    await saveState(state);
    await mongoose.disconnect();
    console.log(`${report.passed}/${checks.length} real-data flow checks passed; ${report.failed} failed. ${KEEP ? 'Explicit Preview captures retained.' : 'Exact Preview cleanup completed.'}`);
    if (report.failed) process.exitCode = 1;
  }
}

main().catch(async error => {
  console.error(`Combined workspace diagnostic stopped (${error instanceof Error ? error.name : 'unknown'}); secrets omitted.`);
  await mongoose.disconnect();
  process.exitCode = 1;
});
