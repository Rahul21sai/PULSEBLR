import './load-env';
import mongoose from 'mongoose';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import User, { newCardToken } from '../lib/models/User';
import Folder from '../lib/models/Folder';
import Contact from '../lib/models/Contact';
import Person from '../lib/models/Person';
import Interaction from '../lib/models/Interaction';
import { isCardProfileId, cardProfileKey } from '../lib/cards/profile-id';
import { publicCardToContactFields } from '../lib/cards/to-contact';
import type { ContactDTO, FolderDTO, MyCardDTO, PublicCardDTO } from '../lib/contacts/types';

const BASE = process.env.PULSEBLR_BASE_URL || 'http://localhost:3207';
const EMAILS = ['stable-card-owner@pulseblr.test', 'stable-card-other@pulseblr.test', 'stable-card-null@pulseblr.test', 'stable-card-recipient-a@pulseblr.test', 'stable-card-recipient-b@pulseblr.test'];
const USER_IDS = EMAILS.map(email => `devlogin:${email}`);
const PHONE = '+919876500456';
const NAME = 'QA same published name';
const results: { label: string; passed: boolean; detail?: string }[] = [];
let failures = 0;

function check(label: string, passed: boolean, detail?: string) {
  results.push({ label, passed, ...(detail ? { detail } : {}) });
  if (!passed) failures++;
  console.log(`${passed ? 'PASS' : 'FAIL'} ${label}${detail ? ` (${detail})` : ''}`);
}

function requireValue<T>(value: T | undefined | null, label: string): T {
  if (value == null) throw new Error(`Missing ${label}`);
  return value;
}

class Actor {
  private cookies = new Map<string, string>();
  constructor(readonly email: string) {}
  get userId() { return `devlogin:${this.email}`; }
  async fetch(path: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    if (this.cookies.size) headers.set('Cookie', [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; '));
    const response = await fetch(BASE + path, { ...init, headers, redirect: 'manual', signal: AbortSignal.timeout(90_000) });
    for (const raw of response.headers.getSetCookie()) {
      const pair = raw.split(';')[0];
      const separator = pair.indexOf('=');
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
  card() { return this.json<{ card: MyCardDTO }>('/api/me/card'); }
  async signIn() {
    const csrf = await this.json<{ csrfToken: string }>('/api/auth/csrf');
    await this.fetch('/api/auth/callback/dev-login', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ email: this.email, csrfToken: csrf.body.csrfToken, callbackUrl: BASE, json: 'true' }).toString() });
    const session = await this.json<{ user?: { id?: string } }>('/api/auth/session');
    if (session.body.user?.id !== this.userId) throw new Error('Synthetic actor sign-in did not match');
    return this;
  }
}

async function publicCard(token: string, eventToken?: string) {
  const response = await fetch(`${BASE}/api/card/${encodeURIComponent(token)}${eventToken ? `?event=${encodeURIComponent(eventToken)}` : ''}`, { redirect: 'manual', signal: AbortSignal.timeout(90_000) });
  return { status: response.status, body: await response.json() as { card?: PublicCardDTO; error?: string } };
}

function tokenFrom(card: MyCardDTO): string {
  return requireValue(card.url, 'owner URL').split('/').at(-1)!;
}

async function folder(actor: Actor, name: string) {
  const response = await actor.post<{ folder?: FolderDTO }>('/api/folders', { name });
  if (response.status !== 201) throw new Error(`Fixture folder creation failed with HTTP ${response.status}`);
  return requireValue(response.body.folder, 'fixture folder');
}

async function capture(actor: Actor, card: PublicCardDTO, folderId: string, rawPayload: string, clientId = randomUUID()) {
  const response = await actor.post<{ contact?: ContactDTO; created?: boolean }>('/api/contacts', {
    ...publicCardToContactFields(card), folderId, rawPayload, clientId, capturedVia: 'qr-url',
  });
  if (![200, 201].includes(response.status)) throw new Error(`Stable-source capture failed with HTTP ${response.status}`);
  const contact = requireValue(response.body.contact, 'fixture contact');
  const stored = requireValue(await Contact.findOne({ _id: contact._id, userId: actor.userId }).lean(), 'stored capture');
  return { ...response, contact, stored, clientId };
}

async function purge() {
  const scope = { userId: { $in: USER_IDS } };
  await Promise.all([Contact.deleteMany(scope), Folder.deleteMany(scope), Person.deleteMany(scope), Interaction.deleteMany(scope), User.deleteMany({ googleId: { $in: USER_IDS } })]);
  const remaining = await Promise.all([Contact.countDocuments(scope), Folder.countDocuments(scope), Person.countDocuments(scope), Interaction.countDocuments(scope), User.countDocuments({ googleId: { $in: USER_IDS } })]);
  check('dedicated stable-identity fixtures are removed', remaining.every(count => count === 0));
}

async function exercise() {
  const [owner, other, nullOwner, recipientA, recipientB] = await Promise.all(EMAILS.map(email => new Actor(email).signIn()));
  const ownerDoc = requireValue(await User.findOne({ googleId: owner.userId }).lean(), 'owner row');
  check('model hydration does not mint profile identity', !new User({ name: 'QA legacy', email: 'stable-hydration@pulseblr.test', googleId: 'stable-hydration', card: { token: newCardToken(), enabled: true, revealPhone: false } }).card?.profileId);
  check('first owner begins without a card', ownerDoc.card == null);
  const firstReads = await Promise.all(Array.from({ length: 10 }, () => owner.card()));
  const firstCards = firstReads.map(item => item.body.card);
  const profileId = requireValue(firstCards[0]?.profileId, 'generated profile identity');
  const token = tokenFrom(firstCards[0]);
  check('ten concurrent first owner reads return one profile identity and URL token', firstReads.every(item => item.status === 200) && isCardProfileId(profileId) && new Set(firstCards.map(item => item.profileId)).size === 1 && new Set(firstCards.map(item => item.url)).size === 1);
  check('profile identity does not encode its URL read capability', profileId !== `cp_${token}` && !firstCards[0].url?.includes(profileId));
  check('new identity remains unpublished with existing privacy defaults', firstCards.every(item => item.enabled === false && item.revealPhone === false) && (await publicCard(token)).status === 404);
  await User.collection.updateOne({ googleId: nullOwner.userId }, { $set: { card: null } });
  const nullReads = await Promise.all(Array.from({ length: 10 }, () => nullOwner.card()));
  check('null legacy card containers bootstrap safely under concurrent reads', nullReads.every(item => item.status === 200 && isCardProfileId(item.body.card.profileId)) && new Set(nullReads.map(item => item.body.card.profileId)).size === 1 && new Set(nullReads.map(item => item.body.card.url)).size === 1);

  const legacyToken = newCardToken();
  await User.collection.updateOne({ googleId: other.userId }, { $set: { card: { token: legacyToken, enabled: false, revealPhone: false, displayName: NAME, headline: 'Legacy published introduction', phone: PHONE } } });
  const refusedReads = await Promise.all([publicCard(legacyToken), publicCard(newCardToken()), publicCard('bad')]);
  check('disabled, unknown and invalid card reads refuse without initializing identity', refusedReads.every(item => item.status === 404) && !(await User.findOne({ googleId: other.userId }).lean())?.card?.profileId);
  await User.collection.updateOne({ googleId: other.userId }, { $set: { 'card.enabled': true } });
  const refusedContexts = await Promise.all([publicCard(legacyToken, newCardToken()), publicCard(legacyToken, 'bad')]);
  check('unknown and invalid explicit contexts refuse without initializing legacy identity', refusedContexts.every(item => item.status === 404) && !(await User.findOne({ googleId: other.userId }).lean())?.card?.profileId);
  const legacyReads = await Promise.all(Array.from({ length: 10 }, () => publicCard(legacyToken)));
  const legacyId = requireValue(legacyReads[0].body.card?.profileId, 'legacy publication identity');
  check('ten anonymous legacy-card reads initialize one identity without an owner visit', legacyReads.every(item => item.status === 200 && item.body.card?.profileId === legacyId) && isCardProfileId(legacyId) && legacyId !== profileId);
  const otherOwnerRead = await other.card();
  check('owner read retains the identity initialized by anonymous publication', otherOwnerRead.body.card.profileId === legacyId && tokenFrom(otherOwnerRead.body.card) === legacyToken && otherOwnerRead.body.card.enabled === true && otherOwnerRead.body.card.revealPhone === false);
  check('legacy auto-initialization preserves publication and hidden phone', legacyReads.every(item => item.body.card?.displayName === NAME && item.body.card.headline === 'Legacy published introduction' && item.body.card.phone === null));

  const setter = await owner.post('/api/me/card', { profileId: legacyId }, 'PUT');
  const anonymousSetter = await fetch(`${BASE}/api/me/card`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ profileId: legacyId }) });
  check('profile identity has no client setter and auth runs first', setter.status === 400 && anonymousSetter.status === 401 && (await owner.card()).body.card.profileId === profileId);
  await owner.post('/api/me/card', { enabled: true, displayName: NAME, headline: 'Independent base introduction', phone: PHONE, revealPhone: false }, 'PUT');
  const base = requireValue((await publicCard(token)).body.card, 'published base');
  check('published identity is independent of internal user identifiers and read credentials', base.profileId === profileId && !JSON.stringify(base).includes(owner.userId) && !JSON.stringify(base).includes(String(ownerDoc._id)) && (await publicCard(profileId)).status === 404);
  const eventOne = await folder(owner, 'PRIVATE stable event one');
  const eventTwo = await folder(owner, 'PRIVATE stable event two');
  const publishReads = await Promise.all(Array.from({ length: 10 }, () => owner.post<{ card: MyCardDTO }>('/api/me/card', { presentation: { folderId: eventOne._id, enabled: true, headline: 'First event introduction', eventLabel: 'Published first event' } }, 'PUT')));
  const urls = publishReads.map(item => item.body.card.presentations?.find(presentation => presentation.folderId === eventOne._id)?.url);
  const eventURL = requireValue(urls[0], 'published event URL');
  const eventToken = requireValue(new URL(eventURL).searchParams.get('event'), 'event capability');
  check('ten concurrent first publications retain one event capability and profile identity', publishReads.every(item => item.status === 200 && item.body.card.profileId === profileId) && urls.every(url => url === eventURL));
  const secondPublish = await owner.post<{ card: MyCardDTO }>('/api/me/card', { presentation: { folderId: eventTwo._id, enabled: true, headline: 'Second event introduction', eventLabel: 'Published second event' }, activeFolderId: eventTwo._id }, 'PUT');
  const secondURL = requireValue(secondPublish.body.card.presentations?.find(item => item.folderId === eventTwo._id)?.url, 'second event URL');
  const secondEventToken = requireValue(new URL(secondURL).searchParams.get('event'), 'second event capability');
  const firstPublic = requireValue((await publicCard(token, eventToken)).body.card, 'first event profile');
  const secondPublic = requireValue((await publicCard(token, secondEventToken)).body.card, 'second event profile');
  const currentBase = requireValue((await publicCard(token)).body.card, 'current base profile');
  check('base and inactive/active event introductions share one stable profile identity', [currentBase, firstPublic, secondPublic].every(card => card.profileId === profileId) && currentBase.headline === 'Independent base introduction' && firstPublic.headline === 'First event introduction' && secondPublic.headline === 'Second event introduction');
  check('context publication exposes no folder identity or hidden phone', !JSON.stringify(firstPublic).includes(eventOne._id) && !JSON.stringify(firstPublic).includes('PRIVATE stable') && firstPublic.phone === null);

  const aOne = await folder(recipientA, 'Stable recipient A first event');
  const aTwo = await folder(recipientA, 'Stable recipient A second event');
  const bOne = await folder(recipientB, 'Stable recipient B event');
  const firstCapture = await capture(recipientA, firstPublic, aOne._id, eventURL);
  const aPerson = requireValue(firstCapture.stored.personId, 'first recipient person').toString();
  check('capture stores the published source identity and primary key', firstCapture.stored.sourceProfileId === profileId && firstCapture.stored.contactKey === cardProfileKey(profileId));
  const replay = await capture(recipientA, firstPublic, aOne._id, eventURL, firstCapture.clientId);
  check('replaying stable-source capture retains one contact and met row', replay.status === 200 && replay.contact._id === firstCapture.contact._id && await Contact.countDocuments({ userId: recipientA.userId, clientId: firstCapture.clientId }) === 1 && await Interaction.countDocuments({ userId: recipientA.userId, contactId: firstCapture.contact._id, kind: 'met' }) === 1);
  const otherCapture = await capture(recipientA, requireValue((await publicCard(legacyToken)).body.card, 'other published profile'), aOne._id, `${BASE}/c/${legacyToken}`);
  check('different published cards with the same name remain different people', otherCapture.stored.personId?.toString() !== aPerson && otherCapture.stored.sourceProfileId === legacyId);
  const bCapture = await capture(recipientB, firstPublic, bOne._id, eventURL);
  check('same source profile remains scoped to each recipient', bCapture.stored.personId?.toString() !== aPerson && await Person.countDocuments({ userId: recipientA.userId, sourceProfileId: profileId }) === 1 && await Person.countDocuments({ userId: recipientB.userId, sourceProfileId: profileId }) === 1);

  await Promise.all([owner.post('/api/me/card', { rotate: true }, 'PUT'), owner.post('/api/me/card', { displayName: 'QA changed published name', headline: 'Edited alongside rotation' }, 'PUT')]);
  const rotated = (await owner.card()).body.card;
  const rotatedToken = tokenFrom(rotated);
  check('concurrent rotation and edit preserve identity without resurrecting old URLs', rotated.profileId === profileId && rotatedToken !== token && rotated.headline === 'Edited alongside rotation' && (await publicCard(token)).status === 404 && (await publicCard(token, eventToken)).status === 404);
  const rotatedEventURL = requireValue(rotated.presentations?.find(item => item.folderId === eventOne._id)?.url, 'rotated event URL');
  check('rotation preserves context capability while replacing its read URL', new URL(rotatedEventURL).searchParams.get('event') === eventToken && rotatedEventURL !== eventURL);
  const afterRotation = requireValue((await publicCard(rotatedToken, secondEventToken)).body.card, 'rotated event profile');
  const rotatedSecondURL = requireValue(rotated.presentations?.find(item => item.folderId === eventTwo._id)?.url, 'rotated second event URL');
  const secondCapture = await capture(recipientA, afterRotation, aTwo._id, rotatedSecondURL);
  check('new name/event/URL rotation still resolve to the same recipient person', secondCapture.stored.personId?.toString() === aPerson && secondCapture.stored.sourceProfileId === profileId && afterRotation.displayName === 'QA changed published name');
  const baseCapture = await capture(recipientA, requireValue((await publicCard(rotatedToken)).body.card, 'rotated base'), aTwo._id, `${BASE}/c/${rotatedToken}`);
  check('base and event captures retain one primary person claim', baseCapture.stored.personId?.toString() === aPerson && await Person.countDocuments({ userId: recipientA.userId, sourceProfileId: profileId }) === 1);
  await recipientA.post(`/api/contacts/${firstCapture.contact._id}`, { sourceProfileId: legacyId }, 'PATCH');
  check('editing an encounter cannot replace its stable source identity', (await Contact.findOne({ _id: firstCapture.contact._id, userId: recipientA.userId }).lean())?.sourceProfileId === profileId);
  await owner.post('/api/me/card', { enabled: false }, 'PUT');
  check('disabled publication reveals no identity and owner retains it', (await publicCard(rotatedToken)).status === 404 && (await publicCard(rotatedToken, eventToken)).status === 404 && (await owner.card()).body.card.profileId === profileId);
  await owner.post('/api/me/card', { enabled: true }, 'PUT');
  check('re-enabling reuses the same identity and read capability', (await publicCard(rotatedToken)).body.card?.profileId === profileId && (await owner.card()).body.card.url === rotated.url);
  const indexes = await User.collection.indexes();
  check('profile identity uses a single-field sparse unique index', indexes.some(index => index.unique === true && index.sparse === true && Object.keys(index.key).length === 1 && index.key['card.profileId'] === 1));
}

async function main() {
  const origin = new URL(BASE);
  if (origin.hostname !== 'localhost' || origin.protocol !== 'http:' || origin.pathname !== '/' || origin.username || origin.password || origin.search || origin.hash) throw new Error('Diagnostic requires HTTP localhost');
  const uri = requireValue(process.env.MONGODB_URI, 'isolated database');
  if (!/^pulseblr_hobnob_[a-zA-Z0-9_]+$/.test(decodeURIComponent(new URL(uri).pathname.slice(1)))) throw new Error('Refusing a non-isolated database');
  await promisify(execFile)(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/diag-hobnob-people.ts', '--verify-server-only'], { cwd: process.cwd(), env: process.env });
  console.log('PASS shared API/database canary preflight');
  await mongoose.connect(uri);
  try { await purge(); await exercise(); }
  catch (error) {
    const detail = error instanceof Error && /^(Missing |Fixture folder |Stable-source capture |Synthetic actor )/.test(error.message) ? error.message : error instanceof Error ? error.name : 'error';
    check('diagnostic completed without an unexpected exception', false, detail);
  }
  finally {
    await purge(); await mongoose.disconnect();
    const output = join(process.cwd(), 'docs/verification/hobnob-parity');
    await mkdir(output, { recursive: true });
    await writeFile(join(output, 'stable-card-identity.json'), JSON.stringify({ passed: failures === 0, checks: results.length, failures, results }, null, 2));
    console.log(`${results.length - failures}/${results.length} checks passed; ${failures} failed.`);
    if (failures) process.exitCode = 1;
  }
}

main().catch(async error => { console.error(`Stable identity diagnostic stopped (${error instanceof Error ? error.name : 'error'}); connection details redacted.`); await mongoose.disconnect(); process.exitCode = 1; });
