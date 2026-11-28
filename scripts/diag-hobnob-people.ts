import './load-env';
import mongoose from 'mongoose';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import Contact from '../lib/models/Contact';
import Folder from '../lib/models/Folder';
import Person from '../lib/models/Person';
import Interaction from '../lib/models/Interaction';
import User from '../lib/models/User';
import Event from '../lib/models/Event';
import { publicCardToContactFields } from '../lib/cards/to-contact';
import type { ContactDTO, FolderDTO, MyCardDTO, PublicCardDTO } from '../lib/contacts/types';

const BASE = process.env.PULSEBLR_BASE_URL || 'http://localhost:3207';
const EMAILS = ['hobnob-owner@pulseblr.test', 'hobnob-visitor@pulseblr.test'] as const;
const USER_IDS = EMAILS.map(email => `devlogin:${email}`);
const STATE_PATH = join(process.env.TEMP || tmpdir(), 'pulseblr-hobnob-fixture.json');
const KEEP = process.argv.includes('--keep');
const CLEANUP = process.argv.includes('--cleanup');
const VERIFY_SERVER_ONLY = process.argv.includes('--verify-server-only');
const PHONE = '+919876500123';
const PHOTO = 'https://images.example.com/hobnob-owner.jpg';
const BASE_PHOTO = 'https://images.example.com/hobnob-base.jpg';
const INSTAGRAM = 'qa.hobnob';
const LINKS = [{ label: 'QA demo', url: 'https://example.com/qa-demo' }, { label: 'QA startup', url: 'http://example.org/qa-site' }];
const BASE_BIO = 'QA base engineering introduction';
const EVENT_BIO = 'QA event demo introduction';
const PUBLIC_LABEL = 'QA Community Evening';
const PRIVATE_NAME = 'PRIVATE Hobnob preparation folder';
let failures = 0;
let checks = 0;

interface Cookie { name: string; value: string; domain: string; path: string; httpOnly: boolean; secure: boolean; sameSite: 'Lax' }
interface FixtureState {
  marker: 'pulseblr-hobnob-fixture'; database: string; baseURL: string; cardToken: string; publicURL: string;
  ownerCookies: Cookie[]; visitorCookies: Cookie[]; folderIds: { owner: string[]; visitor: string[] };
  userIds: string[]; contactIds: string[]; eventIds: string[]; personId?: string;
}
interface PersonRow { _id: string; displayName: string }
interface PeopleResponse { people: PersonRow[]; total: number; hasMore: boolean }
interface FacetsResponse { total: number; folders: { folderId: string; count: number }[]; events: { eventId: string; count: number }[] }

function check(label: string, ok: boolean, detail = '') {
  checks++;
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${detail ? ` (${detail})` : ''}`);
}

function required<T>(value: T | null | undefined, label: string): T {
  if (value == null) throw new Error(`Missing ${label}`);
  return value;
}

function tokenFrom(card: MyCardDTO): string {
  return required(card.url, 'card URL').split('/').at(-1)!;
}

class Session {
  private jar = new Map<string, Cookie>();
  userId = '';

  cookies() { return [...this.jar.values()]; }

  async fetch(path: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    if (this.jar.size) headers.set('Cookie', this.cookies().map(cookie => `${cookie.name}=${cookie.value}`).join('; '));
    const response = await fetch(BASE + path, { ...init, headers, redirect: 'manual', signal: AbortSignal.timeout(90_000) });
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
    const body = await response.json() as T;
    return { status: response.status, body, response };
  }

  post<T>(path: string, body: unknown, method = 'POST') {
    return this.json<T>(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  }

  async signIn(email: string) {
    const csrf = await this.json<{ csrfToken: string }>('/api/auth/csrf');
    await this.fetch('/api/auth/callback/dev-login', { method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ email, csrfToken: csrf.body.csrfToken, callbackUrl: BASE, json: 'true' }).toString() });
    const session = await this.json<{ user?: { id?: string } }>('/api/auth/session');
    this.userId = session.body.user?.id ?? '';
    if (!this.userId) throw new Error('Local dev-login did not issue a session');
    return this;
  }
}

function csvNames(text: string): string[] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  const source = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < source.length; i++) {
    const character = source[i];
    if (character === '"') {
      if (quoted && source[i + 1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (character === ',' && !quoted) { row.push(cell); cell = ''; }
    else if (character === '\n' && !quoted) { row.push(cell.replace(/\r$/, '')); rows.push(row); row = []; cell = ''; }
    else cell += character;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.slice(1).map(item => item[0]).filter(Boolean);
}

async function purge(eventIds: string[]) {
  const owned = { userId: { $in: USER_IDS } };
  await Promise.all([Contact.deleteMany(owned), Folder.deleteMany(owned), Person.deleteMany(owned),
    Interaction.deleteMany(owned), User.deleteMany({ googleId: { $in: USER_IDS } })]);
  if (eventIds.length) await Event.deleteMany({ _id: { $in: eventIds }, sourceEventId: /^hobnob-diag-/ });
  const counts = await Promise.all([Contact.countDocuments(owned), Folder.countDocuments(owned),
    Person.countDocuments(owned), Interaction.countDocuments(owned), User.countDocuments({ googleId: { $in: USER_IDS } })]);
  check('cleanup removes only the synthetic accounts and their rows', counts.every(count => count === 0));
}

async function priorState(database: string): Promise<FixtureState | null> {
  try {
    const state = JSON.parse(await readFile(STATE_PATH, 'utf8')) as FixtureState;
    if (state.marker !== 'pulseblr-hobnob-fixture' || state.database !== database ||
      state.userIds.length !== USER_IDS.length || state.userIds.some(id => !USER_IDS.includes(id))) {
      throw new Error('Existing fixture file belongs to a different database or identity set');
    }
    return state;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

async function createFolder(session: Session, name: string, eventId?: string) {
  const result = await session.post<{ folder?: FolderDTO }>('/api/folders', { name, eventId });
  if (result.status !== 201) throw new Error(`Folder create failed with ${result.status}`);
  return required(result.body.folder, 'created folder');
}

async function createContact(session: Session, fields: Record<string, unknown>) {
  const result = await session.post<{ contact?: ContactDTO }>('/api/contacts', { clientId: randomUUID(), ...fields });
  if (result.status !== 201) throw new Error(`Contact create failed with ${result.status}`);
  return required(result.body.contact, 'created contact');
}

async function assertRecall(session: Session, query: string, names: string[], label: string) {
  const list = await session.json<PeopleResponse>(`/api/people?${query}`);
  const facets = await session.json<FacetsResponse>(`/api/people/facets?${query}`);
  const exported = await session.fetch(`/api/people/export?${query}`);
  const csv = csvNames(await exported.text()).sort();
  const expected = [...names].sort();
  check(`${label}: list and total agree`, list.status === 200 && list.body.total === names.length &&
    JSON.stringify(list.body.people.map(person => person.displayName).sort()) === JSON.stringify(expected), `total=${list.body.total}`);
  check(`${label}: facets agree`, facets.status === 200 && facets.body.total === names.length, `total=${facets.body.total}`);
  check(`${label}: export membership agrees`, exported.status === 200 && JSON.stringify(csv) === JSON.stringify(expected));
  check(`${label}: responses are no-store`, list.response.headers.get('cache-control') === 'no-store' && exported.headers.get('cache-control') === 'no-store');
  return { list: list.body, facets: facets.body };
}

async function assertUnavailable(session: Session, token: string, eventToken: string | undefined, label: string) {
  const query = eventToken === undefined ? '' : `?event=${encodeURIComponent(eventToken)}`;
  const api = await session.fetch(`/api/card/${token}${query}`);
  const page = await session.fetch(`/c/${token}${query}`);
  const text = await page.text();
  check(`${label}: API and public page both return 404`, api.status === 404 && page.status === 404, `API=${api.status}, page=${page.status}`);
  check(`${label}: generic unavailable UI and metadata reveal no introduction`, text.includes('That card is not available') && text.includes('Card not found') && text.includes('noindex') &&
    !text.includes('QA Hobnob Engineer') && !text.includes(BASE_BIO) && !text.includes(EVENT_BIO) && !text.includes(PHONE));
}

async function exercise(database: string): Promise<FixtureState> {
  const owner = await new Session().signIn(EMAILS[0]);
  const visitor = await new Session().signIn(EMAILS[1]);
  const anonymous = new Session();
  check('two distinct synthetic non-admin sessions', owner.userId === USER_IDS[0] && visitor.userId === USER_IDS[1]);
  const events: string[] = [];
  for (let index = 0; index < 2; index++) {
    const event = await Event.create({ title: `QA Hobnob Event ${index + 1}`, description: 'Synthetic diagnostic event',
      source: 'manual', sourceUrl: `https://example.com/hobnob-${index}`, sourceEventId: `hobnob-diag-${randomUUID()}`,
      category: ['Web/Mobile', 'Meetup'], format: 'offline', city: 'Bengaluru', venue: 'QA venue',
      startDateTime: new Date(Date.now() + 86_400_000 * (index + 1)) });
    events.push(event._id.toString());
    currentEventIds.push(event._id.toString());
  }
  const ownerFolder = await createFolder(owner, PRIVATE_NAME, events[0]);
  const alternateFolder = await createFolder(owner, 'PRIVATE alternate event', events[1]);
  const visitorFolders: FolderDTO[] = [];
  for (let index = 0; index < 8; index++) visitorFolders.push(await createFolder(visitor,
    index === 7 ? 'QA seventh-and-beyond folder with a deliberately long event name for mobile review' : `QA visitor event ${index + 1}`,
    index < 2 ? events[index] : undefined));
  const allFolders = await visitor.json<{ folders: FolderDTO[] }>('/api/folders');
  check('all eight visitor folders are returned', allFolders.body.folders.length === 8 && allFolders.body.folders.some(folder => folder._id === visitorFolders[7]._id));

  const initial = await owner.json<{ card: MyCardDTO }>('/api/me/card');
  const token = tokenFrom(initial.body.card);
  const base = await owner.post<{ card: MyCardDTO }>('/api/me/card', { enabled: true, displayName: 'QA Hobnob Engineer',
    headline: BASE_BIO, company: 'QA Engineering', role: 'Engineer', linkedin: 'hobnob-diag-engineer',
    phone: PHONE, revealPhone: false, photoUrl: BASE_PHOTO, instagram: 'https://www.instagram.com/QA.Hobnob/', links: LINKS }, 'PUT');
  check('base publication preserves the minted QR token', base.status === 200 && tokenFrom(base.body.card) === token);
  const baseReloaded = await owner.json<{ card: MyCardDTO }>('/api/me/card');
  check('Instagram and named links survive a fresh owner read', baseReloaded.body.card.instagram === INSTAGRAM && JSON.stringify(baseReloaded.body.card.links) === JSON.stringify(LINKS));
  const publicBase = await anonymous.json<{ card: PublicCardDTO }>(`/api/card/${token}`);
  const html = await (await anonymous.fetch(`/c/${token}`)).text();
  const vcf = await (await anonymous.fetch(`/api/card/${token}?format=vcf`)).text();
  check('hidden phone is absent from public JSON, HTML and vCard', publicBase.body.card.phone === null && !JSON.stringify(publicBase.body).includes(PHONE) && !html.includes(PHONE) && !vcf.includes(PHONE));
  check('account email and identity stay private', !JSON.stringify(publicBase.body).includes(EMAILS[0]) && !JSON.stringify(publicBase.body).includes(owner.userId));
  check('public vCard remains importable', vcf.startsWith('BEGIN:VCARD\r\nVERSION:3.0') && vcf.includes('FN:QA Hobnob Engineer'));
  check('base public JSON, HTML and vCard include chosen social and named URLs', publicBase.body.card.instagram === INSTAGRAM && JSON.stringify(publicBase.body.card.links) === JSON.stringify(LINKS) &&
    html.includes(`https://www.instagram.com/${INSTAGRAM}/`) && LINKS.every(link => html.includes(link.url) && html.includes(link.label)) &&
    vcf.replace(/\r\n /g, '').includes(`URL:https://www.instagram.com/${INSTAGRAM}/`) && LINKS.every(link => vcf.replace(/\r\n /g, '').includes(`URL:${link.url}`)));
  check('private card GET is no-store', initial.response.headers.get('cache-control') === 'no-store');
  for (const body of ['{', '[]', JSON.stringify({ enabled: 'yes' }), JSON.stringify({ website: 'javascript:alert(1)' }), JSON.stringify({ photoUrl: 'https://127.0.0.1/p.jpg' }),
    JSON.stringify({ instagram: 'https://instagram.com.evil.example/qa' }), JSON.stringify({ links: [{ label: 'Unsafe', url: 'javascript:alert(1)' }] })]) {
    const request = { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body };
    const signedOut = await anonymous.fetch('/api/me/card', request);
    const signedIn = await owner.fetch('/api/me/card', request);
    const text = await signedIn.text();
    check('auth precedes malformed card validation', signedOut.status === 401 && signedIn.status === 400 && !/ValidationError|User validation|card\./.test(text), `anonymous=${signedOut.status}, owner=${signedIn.status}`);
  }
  const phoneOn = await owner.post<{ card: MyCardDTO }>('/api/me/card', { revealPhone: true }, 'PUT');
  const phonePublic = await anonymous.json<{ card: PublicCardDTO }>(`/api/card/${token}`);
  check('phone becomes public only after opt-in', phoneOn.status === 200 && phonePublic.body.card.phone === PHONE);
  await owner.post('/api/me/card', { revealPhone: false }, 'PUT');
  const unowned = await visitor.post('/api/me/card', { presentation: { folderId: ownerFolder._id, enabled: true } }, 'PUT');
  check('an unowned event presentation is refused with 404', unowned.status === 404);
  const published = await owner.post<{ card: MyCardDTO }>('/api/me/card', {
    presentation: { folderId: ownerFolder._id, enabled: true, headline: EVENT_BIO, photoUrl: PHOTO, eventLabel: PUBLIC_LABEL }, activeFolderId: ownerFolder._id,
  }, 'PUT');
  const contextURL = required(published.body.card.presentations?.find(item => item.folderId === ownerFolder._id)?.url, 'published context URL');
  const contextToken = required(new URL(contextURL).searchParams.get('event'), 'published context token');
  const eventPath = `/c/${token}?event=${contextToken}`;
  const eventAPI = `/api/card/${token}?event=${contextToken}`;
  check('published context URL is an independent capability without folder identity', new URL(contextURL).origin === new URL(BASE).origin && /^[A-Za-z0-9_-]{22}$/.test(contextToken) &&
    !contextURL.includes(ownerFolder._id) && !contextURL.includes(PRIVATE_NAME));
  const publicEvent = await anonymous.json<{ card: PublicCardDTO }>(eventAPI);
  const eventHtmlResponse = await anonymous.fetch(eventPath);
  const eventHtml = await eventHtmlResponse.text();
  const eventVcf = await (await anonymous.fetch(`${eventAPI}&format=vcf`)).text();
  check('event publication changes photo, bio and public label without token rotation', published.status === 200 && tokenFrom(published.body.card) === token && publicEvent.body.card.headline === EVENT_BIO && publicEvent.body.card.photoUrl === PHOTO && publicEvent.body.card.eventLabel === PUBLIC_LABEL);
  check('public JSON and HTML contain no private folder name or id', !JSON.stringify(publicEvent.body).includes(PRIVATE_NAME) && !JSON.stringify(publicEvent.body).includes(ownerFolder._id) && !eventHtml.includes(PRIVATE_NAME) && !eventHtml.includes(ownerFolder._id));
  check('event public HTML retains the event-aware sign-in callback', eventHtmlResponse.status === 200 && eventHtml.includes(`/login?callbackUrl=${encodeURIComponent(eventPath)}`));
  check('event vCard keeps chosen links and canonical base card URL without hidden phone', !eventVcf.includes(PHONE) && !eventHtml.includes(PHONE) && publicEvent.body.card.phone === null &&
    eventVcf.replace(/\r\n /g, '').includes(`URL:${BASE}/c/${token}\r\n`) && eventVcf.replace(/\r\n /g, '').includes(`URL:https://www.instagram.com/${INSTAGRAM}/`) &&
    LINKS.every(link => eventVcf.replace(/\r\n /g, '').includes(`URL:${link.url}`)));
  const baseWhileActive = await anonymous.json<{ card: PublicCardDTO }>(`/api/card/${token}`);
  check('active event never replaces the base introduction', baseWhileActive.body.card.headline === BASE_BIO && baseWhileActive.body.card.photoUrl === BASE_PHOTO && baseWhileActive.body.card.eventLabel === null);
  await owner.post('/api/me/card', { presentation: { folderId: alternateFolder._id, enabled: true, headline: 'QA alternate introduction', eventLabel: 'QA alternate event' }, activeFolderId: alternateFolder._id }, 'PUT');
  const inactiveEvent = await anonymous.json<{ card: PublicCardDTO }>(eventAPI);
  const baseAfterSwitch = await anonymous.json<{ card: PublicCardDTO }>(`/api/card/${token}`);
  check('old explicit event introduction remains available after switching active event', inactiveEvent.status === 200 && inactiveEvent.body.card.headline === EVENT_BIO && inactiveEvent.body.card.photoUrl === PHOTO);
  check('base introduction remains independent after switching active event', baseAfterSwitch.body.card.headline === BASE_BIO && baseAfterSwitch.body.card.photoUrl === BASE_PHOTO && baseAfterSwitch.body.card.eventLabel === null);
  await assertUnavailable(anonymous, token, randomBytes(16).toString('base64url'), 'Unknown event context');
  await assertUnavailable(anonymous, token, '', 'Invalid event context');
  await assertUnavailable(anonymous, randomBytes(16).toString('base64url'), undefined, 'Unknown base card');
  await owner.post('/api/me/card', { presentation: { folderId: ownerFolder._id, enabled: false } }, 'PUT');
  await assertUnavailable(anonymous, token, contextToken, 'Private event context');
  const republished = await owner.post<{ card: MyCardDTO }>('/api/me/card', { presentation: { folderId: ownerFolder._id, enabled: true } }, 'PUT');
  check('republishing an existing context preserves its capability URL', republished.body.card.presentations?.find(item => item.folderId === ownerFolder._id)?.url === contextURL);

  const captureClientId = randomUUID();
  const capturePayload = { ...publicCardToContactFields(publicEvent.body.card), folderId: visitorFolders[0]._id,
    clientId: captureClientId, capturedVia: 'qr-url', rawPayload: contextURL, note: 'contactneedle neural compiler conversation' };
  const captured = await visitor.post<{ contact?: ContactDTO }>('/api/contacts', capturePayload);
  const contact = required(captured.body.contact, 'card capture');
  check('visitor saves the published encounter snapshot', captured.status === 201 && contact.cardSnapshot?.bio === EVENT_BIO && contact.cardSnapshot.eventLabel === PUBLIC_LABEL && contact.cardSnapshot.photoUrl === PHOTO);
  check('encounter snapshot preserves social links and explicit raw context URL', contact.cardSnapshot?.instagram === INSTAGRAM && JSON.stringify(contact.cardSnapshot.links) === JSON.stringify(LINKS) && contact.rawPayload === contextURL);
  const replay = await visitor.post<{ contact?: ContactDTO; created?: boolean }>('/api/contacts', capturePayload);
  check('clientId replay returns the same contact', replay.status === 200 && replay.body.contact?._id === contact._id && replay.body.created === false);
  check('replay creates one Contact and one met interaction', await Contact.countDocuments({ userId: visitor.userId, clientId: captureClientId }) === 1 && await Interaction.countDocuments({ userId: visitor.userId, contactId: contact._id, kind: 'met' }) === 1);
  const cardRecord = required(await Contact.findOne({ _id: contact._id, userId: visitor.userId }).lean(), 'card readback');
  const personId = required(cardRecord.personId, 'card person').toString();
  const plain = await createContact(visitor, { folderId: visitorFolders[1]._id, name: contact.name,
    linkedin: 'https://www.linkedin.com/in/hobnob-diag-engineer?fromQR=1', capturedVia: 'qr-linkedin' });
  const plainRecord = required(await Contact.findOne({ _id: plain._id, userId: visitor.userId }).lean(), 'plain LinkedIn readback');
  check('plain LinkedIn and card capture resolve to one Person', plainRecord.personId?.toString() === personId && await Person.countDocuments({ userId: visitor.userId, contactKeys: 'li:hobnob-diag-engineer' }) === 1);
  const [contactIndexes, interactionIndexes, folderIndexes] = await Promise.all([
    Contact.collection.indexes(), Interaction.collection.indexes(), Folder.collection.indexes(),
  ]);
  check('database enforces capture and timeline replay indexes',
    contactIndexes.some(index => index.unique === true && index.key.userId === 1 && index.key.clientId === 1) &&
    interactionIndexes.some(index => index.unique === true && index.key.userId === 1 && index.key.contactId === 1 && index.partialFilterExpression?.kind === 'met'));
  check('offline folder index is partial rather than compound sparse', folderIndexes.some(index => index.unique === true && index.key.userId === 1 && index.key.clientId === 1 && Boolean(index.partialFilterExpression) && !index.sparse));
  check('saving a card never creates contacts for its publisher', await Contact.countDocuments({ userId: owner.userId }) === 0);
  const changed = await owner.post<{ card: MyCardDTO }>('/api/me/card', { instagram: 'changed.qa', links: [{ label: 'Changed', url: 'https://example.com/changed' }],
    presentation: { folderId: ownerFolder._id, headline: 'Changed after encounter', eventLabel: 'Changed after encounter' } }, 'PUT');
  check('ordinary profile edits preserve the existing context capability', changed.body.card.presentations?.find(item => item.folderId === ownerFolder._id)?.url === contextURL);
  await visitor.post(`/api/contacts/${contact._id}`, { cardSnapshot: { bio: 'Attempted rewrite', eventLabel: 'Attempted rewrite', instagram: 'rewrite.qa', links: [{ label: 'Rewrite', url: 'https://example.com/rewrite' }] } }, 'PATCH');
  const saved = required(await Contact.findOne({ _id: contact._id, userId: visitor.userId }).lean(), 'snapshot readback');
  check('publisher edits and contact PATCH preserve the original snapshot', saved.cardSnapshot?.bio === EVENT_BIO && saved.cardSnapshot.eventLabel === PUBLIC_LABEL);
  check('publisher edits and contact PATCH cannot rewrite saved Instagram or named links', saved.cardSnapshot?.instagram === INSTAGRAM && JSON.stringify(saved.cardSnapshot.links) === JSON.stringify(LINKS));
  await owner.post('/api/me/card', { instagram: '', links: [] }, 'PUT');
  const cleared = await owner.json<{ card: MyCardDTO }>('/api/me/card');
  const clearedPublic = await anonymous.json<{ card: PublicCardDTO }>(eventAPI);
  check('explicit empty values persistently clear social and named links', !cleared.body.card.instagram && cleared.body.card.links?.length === 0 && clearedPublic.body.card.instagram === null && clearedPublic.body.card.links?.length === 0);
  await visitor.post(`/api/people/${personId}`, { note: 'interactionneedle follow up after demo' }, 'PATCH');
  const ownerContact = await createContact(owner, { folderId: ownerFolder._id, name: 'QA Owner Secret', note: 'ownerisolationneedle contactneedle interactionneedle', linkedin: 'hobnob-owner-secret' });

  await assertRecall(visitor, 'q=contactneedle', ['QA Hobnob Engineer'], 'Contact note recall');
  await assertRecall(visitor, 'q=interactionneedle', ['QA Hobnob Engineer'], 'Interaction note recall');
  const eventRecall = await assertRecall(visitor, `eventId=${events[0]}&folderId=${visitorFolders[0]._id}&q=contactneedle`, ['QA Hobnob Engineer'], 'Combined event-folder-note recall');
  check('context facet counts agree with filtered membership', eventRecall.facets.folders.find(folder => folder.folderId === visitorFolders[0]._id)?.count === 1 && eventRecall.facets.events.find(event => event.eventId === events[0])?.count === 1);
  await assertRecall(visitor, `folderId=${visitorFolders[7]._id}`, [], 'Empty owned event');
  await assertRecall(visitor, `folderId=${ownerFolder._id}`, [], 'Unowned folder isolation');
  await assertRecall(visitor, 'q=ownerisolationneedle', [], 'Other-user note isolation');
  await assertRecall(owner, 'q=contactneedle', [ownerContact.name], 'Reverse note isolation');
  await assertRecall(owner, `folderId=${visitorFolders[0]._id}`, [], 'Reverse folder isolation');
  const crossed = await owner.fetch(`/api/people/${personId}`);
  check('id-addressable People reads refuse the other account', crossed.status === 404);
  const eventTwoOnly = await createContact(visitor, { folderId: visitorFolders[1]._id, name: 'QA Event Two Only', linkedin: 'hobnob-event-two-only' });
  await assertRecall(visitor, `eventId=${events[0]}&folderId=${visitorFolders[1]._id}`, ['QA Hobnob Engineer'], 'Event-folder intersection');
  await Event.deleteOne({ _id: events[1], sourceEventId: /^hobnob-diag-/ });
  await assertRecall(visitor, `eventId=${events[1]}`, ['QA Hobnob Engineer', eventTwoOnly.name], 'Deleted event keeps encounter recall');

  const target = await createContact(visitor, { folderId: visitorFolders[7]._id, name: 'ZZ QA Pagination Target',
    linkedin: 'hobnob-pagination-target', note: 'beyondfortyneedle' });
  for (let batch = 0; batch < 11; batch++) await Promise.all(Array.from({ length: 4 }, (_, offset) => {
    const index = batch * 4 + offset;
    return createContact(visitor, { folderId: visitorFolders[2]._id, name: `AA QA Recall Filler ${String(index).padStart(2, '0')}`, linkedin: `hobnob-filler-${index}` });
  }));
  const firstPage = await visitor.json<PeopleResponse>('/api/people?sort=name&limit=40');
  check('pagination target is beyond the first forty', firstPage.body.people.length === 40 && firstPage.body.hasMore && !firstPage.body.people.some(person => person.displayName === target.name));
  await assertRecall(visitor, `q=beyondfortyneedle&folderId=${visitorFolders[7]._id}`, [target.name], 'Recall before pagination');
  const vanished = new mongoose.Types.ObjectId().toString();
  await assertRecall(visitor, `eventId=${vanished}`, [], 'Missing event context');

  await owner.post(`/api/folders/${ownerFolder._id}`, { archived: true }, 'PATCH');
  const archivedPublic = await anonymous.json<{ card: PublicCardDTO }>(`/api/card/${token}`);
  check('archiving an event leaves the independent base card unchanged', archivedPublic.body.card.headline === BASE_BIO && archivedPublic.body.card.photoUrl === BASE_PHOTO && archivedPublic.body.card.eventLabel === null);
  await assertUnavailable(anonymous, token, contextToken, 'Archived event context');
  const archivedPublish = await owner.post('/api/me/card', { presentation: { folderId: ownerFolder._id, enabled: true }, activeFolderId: ownerFolder._id }, 'PUT');
  check('archived event cannot publish', archivedPublish.status === 400);
  await owner.post('/api/me/card', { enabled: false }, 'PUT');
  check('disabled card API and vCard refuse the old token', (await anonymous.fetch(`/api/card/${token}`)).status === 404 && (await anonymous.fetch(`/api/card/${token}?format=vcf`)).status === 404);
  const disabledPage = await anonymous.fetch(`/c/${token}`);
  const disabledHtml = await disabledPage.text();
  check('disabled public HTML contains no published card details', !disabledHtml.includes(EVENT_BIO) && !disabledHtml.includes(BASE_BIO) && disabledHtml.includes('That card is not available'));
  check('disabled base public page returns 404', disabledPage.status === 404);
  const rotated = await owner.post<{ card: MyCardDTO }>('/api/me/card', { rotate: true, enabled: true, activeFolderId: null }, 'PUT');
  const finalToken = tokenFrom(rotated.body.card);
  check('rotation revokes old links and leaves the replacement live', finalToken !== token && (await anonymous.fetch(`/api/card/${token}`)).status === 404 && (await anonymous.fetch(`/api/card/${finalToken}`)).status === 200);
  await assertUnavailable(anonymous, token, contextToken, 'Rotated event URL');
  await owner.post(`/api/folders/${ownerFolder._id}`, { archived: false }, 'PATCH');
  const finalPublish = await owner.post<{ card: MyCardDTO }>('/api/me/card', { instagram: INSTAGRAM, links: LINKS,
    presentation: { folderId: ownerFolder._id, enabled: true, headline: EVENT_BIO, photoUrl: PHOTO, eventLabel: PUBLIC_LABEL }, activeFolderId: ownerFolder._id }, 'PUT');
  const finalPublicURL = required(finalPublish.body.card.presentations?.find(item => item.folderId === ownerFolder._id)?.url, 'final published context URL');
  check('base token rotation keeps the owned event capability while replacing its URL', new URL(finalPublicURL).searchParams.get('event') === contextToken && finalPublicURL !== contextURL);
  const finalCard = await anonymous.json<{ card: PublicCardDTO }>(`/api/card/${finalToken}?event=${contextToken}`);
  check('final retained public event fixture has expected introduction and links', finalCard.status === 200 && finalCard.body.card.headline === EVENT_BIO && finalCard.body.card.photoUrl === PHOTO &&
    finalCard.body.card.instagram === INSTAGRAM && JSON.stringify(finalCard.body.card.links) === JSON.stringify(LINKS));
  const contactIds = (await Contact.find({ userId: { $in: USER_IDS } }).select('_id').lean()).map(row => row._id.toString());
  check('browser fixture remains scoped to synthetic users', contactIds.includes(ownerContact._id) && contactIds.includes(contact._id));
  return { marker: 'pulseblr-hobnob-fixture', database, baseURL: BASE, cardToken: finalToken, publicURL: finalPublicURL,
    ownerCookies: owner.cookies(), visitorCookies: visitor.cookies(), folderIds: { owner: [ownerFolder._id, alternateFolder._id], visitor: visitorFolders.map(folder => folder._id) },
    userIds: USER_IDS, contactIds, eventIds: events, personId };
}

const currentEventIds: string[] = [];

async function verifyServerDatabase() {
  const nonce = randomUUID();
  const token = randomUUID().replace(/-/g, '');
  const marker = `hobnob-canary-${nonce}`;
  const googleId = `hobnob-canary:${nonce}`;
  const user = await User.create({
    googleId, email: `${nonce}@hobnob-canary.invalid`, name: marker,
    card: { displayName: marker, headline: marker, enabled: true, revealPhone: false, token },
  });
  const filter = { _id: user._id, googleId, 'card.token': token };
  try {
    const response = await fetch(`${BASE}/api/card/${token}`, {
      redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(45_000),
    });
    const body = await response.json().catch(() => null) as { card?: PublicCardDTO } | null;
    const matches = response.status === 200 && body?.card?.displayName === marker && body.card.headline === marker;
    check('local API resolves a fresh isolated-database canary', matches);
    if (!matches) throw new Error('API server does not resolve the isolated database canary; refusing HTTP sign-in and mutations');
  } finally {
    await User.deleteOne(filter);
    const removed = !(await User.exists(filter));
    check('database canary is removed after the server check', removed);
    if (!removed) throw new Error('Server-check canary cleanup failed');
  }
}

async function main() {
  const origin = new URL(BASE);
  if (origin.hostname !== 'localhost' || origin.protocol !== 'http:' || origin.username || origin.password || origin.pathname !== '/') throw new Error('Diagnostic requires an HTTP localhost base URL');
  const uri = required(process.env.MONGODB_URI, 'isolated MONGODB_URI');
  const database = decodeURIComponent(new URL(uri).pathname.slice(1));
  if (!/^pulseblr_hobnob_[a-zA-Z0-9_]+$/.test(database)) throw new Error('Refusing a database outside pulseblr_hobnob_*');
  await mongoose.connect(uri);
  if (mongoose.connection.name !== database) throw new Error('Connected database differs from the isolated URI marker');
  if (VERIFY_SERVER_ONLY || !CLEANUP) await verifyServerDatabase();
  if (VERIFY_SERVER_ONLY) {
    console.log('Server database verification completed');
    await mongoose.disconnect();
    return;
  }
  const existing = await priorState(database);
  currentEventIds.push(...(existing?.eventIds ?? []));
  let retained = false;
  try {
    if (CLEANUP) { await purge(currentEventIds); await unlink(STATE_PATH).catch(() => undefined); return; }
    await purge(currentEventIds);
    currentEventIds.length = 0;
    console.log(`Hobnob People diagnostic: ${BASE}, isolated database ${database}`);
    const fixture = await exercise(database);
    if (KEEP && failures === 0) {
      await writeFile(STATE_PATH, JSON.stringify(fixture, null, 2), { mode: 0o600 });
      retained = true;
      console.log(`Synthetic browser fixture retained at ${STATE_PATH}`);
    }
  } finally {
    if (!retained && !CLEANUP) { await purge(currentEventIds); await unlink(STATE_PATH).catch(() => undefined); }
    await mongoose.disconnect();
    console.log(`${checks - failures}/${checks} checks passed; ${failures} failed.`);
    if (failures) process.exitCode = 1;
  }
}

main().catch(async error => {
  console.error(error instanceof Error ? error.message : 'Diagnostic failed');
  await mongoose.disconnect();
  process.exitCode = 1;
});
