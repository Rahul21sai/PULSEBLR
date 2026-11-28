import './load-env';
import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { readFile, writeFile, mkdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import Contact from '../lib/models/Contact';
import Person from '../lib/models/Person';
import Folder from '../lib/models/Folder';
import Interaction from '../lib/models/Interaction';
import User, { newCardProfileId } from '../lib/models/User';
import TrackerEntry from '../lib/models/TrackerEntry';
import type { ContactDTO, ContactInput } from '../lib/contacts/types';

const BASE = process.env.PULSEBLR_BASE_URL || 'http://localhost:3207';
const EMAILS = ['source-core-recipient@pulseblr.test', 'source-core-other@pulseblr.test'] as const;
const USER_IDS = EMAILS.map(email => `devlogin:${email}`);
const STATE = join(process.env.TEMP || tmpdir(), 'pulseblr-source-core-fixture.json');
const OUT = join(process.cwd(), 'docs/verification/hobnob-parity/source-core-regressions.json');
const results: Array<{ label: string; passed: boolean }> = [];
let failed = 0;
function check(label: string, passed: boolean) { results.push({ label, passed }); console.log(`${passed ? 'PASS' : 'FAIL'} ${label}`); if (!passed) failed++; }
function need<T>(value: T | null | undefined, label: string): T { if (value == null) throw new Error(`Missing ${label}`); return value; }
class Session {
  private cookies = new Map<string, string>();
  userId = '';
  async fetch(path: string, init: RequestInit = {}) {
    const headers = new Headers(init.headers);
    if (this.cookies.size) headers.set('Cookie', [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '));
    const response = await fetch(BASE + path, { ...init, headers, redirect: 'manual', signal: AbortSignal.timeout(60_000) });
    for (const line of response.headers.getSetCookie()) { const pair = line.split(';')[0]; const i = pair.indexOf('='); if (i > 0) this.cookies.set(pair.slice(0, i), pair.slice(i + 1)); }
    return response;
  }
  async json<T>(path: string, init: RequestInit = {}) { const response = await this.fetch(path, init); return { status: response.status, body: await response.json() as T }; }
  post<T>(path: string, body: unknown, method = 'POST') { return this.json<T>(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
  async login(email: typeof EMAILS[number]) {
    const csrf = await this.json<{ csrfToken: string }>('/api/auth/csrf');
    await this.fetch('/api/auth/callback/dev-login', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ email, csrfToken: csrf.body.csrfToken, callbackUrl: BASE, json: 'true' }).toString() });
    this.userId = (await this.json<{ user?: { id?: string } }>('/api/auth/session')).body.user?.id ?? '';
    if (this.userId !== `devlogin:${email}`) throw new Error('Dedicated dev-login failed');
    return this;
  }
}
async function guard() {
  const code = await new Promise<number>((resolve, reject) => { const p = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/diag-hobnob-people.ts', '--verify-server-only'], { cwd: process.cwd(), env: { ...process.env, PULSEBLR_BASE_URL: BASE }, stdio: 'inherit', windowsHide: true }); p.once('error', reject); p.once('close', code => resolve(code ?? 1)); });
  if (code) throw new Error('Shared database/API pairing proof failed');
}
async function purge() {
  const filter = { userId: { $in: USER_IDS } };
  await Promise.all([Contact.deleteMany(filter), Person.deleteMany(filter), Interaction.deleteMany(filter), Folder.deleteMany(filter), TrackerEntry.deleteMany(filter), User.deleteMany({ googleId: { $in: USER_IDS } })]);
}
async function main() {
  const run = process.argv.includes('--run'); const cleanup = process.argv.includes('--cleanup');
  if (!run && !cleanup) { console.log('Plan only. Use --run [--keep] on the matched pulseblr_hobnob_* localhost test server; --cleanup removes only two exact source-core fixture identities.'); return; }
  if (run && cleanup) throw new Error('Choose run or cleanup');
  const origin = new URL(BASE);
  const uri = need(process.env.MONGODB_URI, 'isolated database URI'); const database = decodeURIComponent(new URL(uri).pathname.slice(1));
  if (origin.hostname !== 'localhost' || origin.protocol !== 'http:' || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash || !/^pulseblr_hobnob_[a-zA-Z0-9_]+$/.test(database)) throw new Error('Refusing a non-isolated localhost fixture');
  if (cleanup) {
    const state = JSON.parse(await readFile(STATE, 'utf8')) as { marker: string; database: string; baseURL: string; userIds: string[] };
    if (state.marker !== 'source-core' || state.database !== database || state.baseURL !== BASE || state.userIds.length !== 2 || state.userIds.some(id => !USER_IDS.includes(id))) throw new Error('Fixture cleanup state does not match');
  } else await guard();
  await mongoose.connect(uri);
  try {
    await purge();
    if (cleanup) { await unlink(STATE); console.log('Dedicated source-core fixtures removed'); return; }
    await writeFile(STATE, JSON.stringify({ marker: 'source-core', database, baseURL: BASE, userIds: USER_IDS }), { mode: 0o600 });
    const a = await new Session().login(EMAILS[0]); const b = await new Session().login(EMAILS[1]);
    const folder = async (name: string) => need((await a.post<{ folder?: { _id: string } }>('/api/folders', { name })).body.folder, name)._id;
    const first = await folder('Source core first context'); const second = await folder('Source core second context');
    const capture = async (fields: Omit<ContactInput, 'clientId'> & { clientId?: string }, session = a) => {
      const result = await session.post<{ contact?: ContactDTO }>('/api/contacts', { clientId: randomUUID(), ...fields });
      if (![200, 201].includes(result.status)) throw new Error(`Capture refused with ${result.status}`);
      return need(result.body.contact, 'capture');
    };
    const personId = async (contact: ContactDTO, userId = a.userId) => String(need(await Contact.findOne({ _id: contact._id, userId }).select('personId').lean(), 'stored capture').personId);
    const li = `source-core-${randomUUID()}`;
    const old = await capture({ name: 'Source core weak name', folderId: first });
    await a.post(`/api/contacts/${old._id}`, { linkedin: `https://www.linkedin.com/in/${li}` }, 'PATCH');
    const source = newCardProfileId();
    const card = await capture({ name: 'Source core profile', sourceProfileId: source, linkedin: `https://www.linkedin.com/in/${li}`, folderId: second });
    const canonical = await personId(card);
    check('first card reuses prior name-to-LinkedIn person', canonical === await personId(old));
    const claimed = need(await Person.findOne({ _id: canonical, userId: a.userId }).lean(), 'claimed person');
    check('claim removes retained weak names', !claimed.contactKeys.some(key => key.startsWith('nm:')));
    const unrelated = await capture({ name: 'Source core weak name', folderId: first });
    check('later unrelated same-name source-less capture does not attach to profile', await personId(unrelated) !== canonical);
    await a.post(`/api/contacts/${old._id}`, { name: 'Source core renamed legacy record', linkedin: '' }, 'PATCH');
    check('editing already-owned legacy capture keeps ownership without minting name alias', await personId(old) === canonical &&
      !(await Person.findById(canonical).lean())?.contactKeys.some(key => key.startsWith('nm:')));
    const stable = await capture({ name: 'Source core changed name', sourceProfileId: source, folderId: first });
    check('known source survives hidden LinkedIn and changed name', await personId(stable) === canonical);
    const repeatRows = (await a.json<{ contacts: Array<ContactDTO & { metCount?: number }> }>('/api/contacts?repeatOnly=true&withMetCount=true')).body.contacts;
    check('canonical contact repeat counts bridge old LinkedIn and card keys', [card._id, stable._id, old._id].every(id => repeatRows.some(row => row._id === id && row.metCount === 2)) && !repeatRows.some(row => row._id === unrelated._id));
    const phase = await a.json<{ repeatConnections: Array<{ contactKey: string; eventCount: number }> }>('/api/phase6/repeat-connections');
    check('phase6 reports one canonical old-channel/card repeat', phase.body.repeatConnections.some(row => row.contactKey === `card:${source}` && row.eventCount === 2));
    const raceSource = newCardProfileId();
    const race = await Promise.all([1, 2, 3].map(i => capture({ name: `Source core race ${i}`, sourceProfileId: raceSource, folderId: first })));
    const racePeople = new Set(await Promise.all(race.map(contact => personId(contact))));
    check('concurrent first source captures claim one person', racePeople.size === 1 && await Person.countDocuments({ userId: a.userId, sourceProfileId: raceSource }) === 1);
    const replayId = randomUUID(); const replayBody = { name: 'Source core replay', sourceProfileId: raceSource, folderId: first, clientId: replayId };
    await Promise.all([capture(replayBody), capture(replayBody)]);
    const replayContact = need(await Contact.findOne({ userId: a.userId, clientId: replayId }).lean(), 'replayed capture');
    check('concurrent source client replay has one capture and met interaction', await Contact.countDocuments({ userId: a.userId, clientId: replayId }) === 1 && await Interaction.countDocuments({ userId: a.userId, contactId: replayContact._id, kind: 'met' }) === 1);
    const other = await capture({ name: 'Source core other user', sourceProfileId: source, withoutEvent: true }, b);
    check('same public identifier remains recipient-scoped', await personId(other, b.userId) !== canonical);
    const otherSource = newCardProfileId();
    const collision = await capture({ name: 'Source core different card', sourceProfileId: otherSource, linkedin: `https://www.linkedin.com/in/${li}`, folderId: first });
    const collisionId = await personId(collision);
    check('different existing source profile does not automatically join shared LinkedIn owner', collisionId !== canonical);
    const suggestions = await a.json<{ pairs: Array<{ a: { _id: string }; b: { _id: string } }> }>('/api/people/merge');
    check('source alias conflict is exposed for review', suggestions.body.pairs.some(pair => [pair.a._id, pair.b._id].includes(canonical) && [pair.a._id, pair.b._id].includes(collisionId)));
    await a.post('/api/people/merge', { action: 'dismiss', personId: canonical, otherId: collisionId });
    const dismissed = await a.json<{ pairs: Array<{ a: { _id: string }; b: { _id: string } }> }>('/api/people/merge');
    check('review dismissal remains effective', !dismissed.body.pairs.some(pair => [pair.a._id, pair.b._id].includes(canonical) && [pair.a._id, pair.b._id].includes(collisionId)));
    await a.post(`/api/contacts/${card._id}`, { sourceProfileId: otherSource }, 'PATCH');
    await a.post(`/api/contacts/${old._id}`, { sourceProfileId: otherSource }, 'PATCH');
    check('source replacement and late addition remain immutable', (await Contact.findById(card._id).lean())?.sourceProfileId === source && (await Contact.findById(old._id).lean())?.sourceProfileId === undefined);
    await mkdir(join(process.cwd(), 'docs/verification/hobnob-parity'), { recursive: true });
    await writeFile(OUT, JSON.stringify({ scope: 'Guarded isolated database; exactly two dedicated source-core identities', database, results, failures: failed }, null, 2));
    console.log(`${results.length - failed}/${results.length} focused source core checks passed`);
    if (!process.argv.includes('--keep') && !failed) { await purge(); await unlink(STATE); }
  } finally { await mongoose.disconnect(); }
}
main().catch(async error => { console.error(error instanceof Error ? error.message : 'Core diagnostic failed'); failed++; await mongoose.disconnect().catch(() => {}); process.exitCode = 1; }).finally(() => { if (failed) process.exitCode = 1; });
