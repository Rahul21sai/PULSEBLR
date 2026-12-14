/* Explicit run: node scripts/diag-clean-explore.js --run. The default is plan-only. */
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createHash, randomUUID } = require('node:crypto');
const assert = require('node:assert/strict');

const ROOT = path.resolve(__dirname, '..');
const MAIN_EVENTS = process.argv.includes('--main-events');
const BUILT_PREVIEW = process.argv.includes('--built-preview') || MAIN_EVENTS;
const OUTPUT = MAIN_EVENTS ? path.join(ROOT, 'docs/verification/main-events-2026-10-31/built-preview')
  : path.join(ROOT, 'docs/verification/clean-explore-2026-10-31', ...(BUILT_PREVIEW ? ['built-preview'] : []));
const HOME_LABEL = MAIN_EVENTS ? 'Events' : 'Explore';
const MAIN_HEADLINE = 'Bengaluru tech events';
const DATABASE = 'pulseblr_hobnob_20261027';
const EMAIL = 'local-review@pulseblr.test';
const USER_ID = `devlogin:${EMAIL}`;
const EVENTS = [
  { id: '6ad5cf28dbec857d6821d2b3', query: 'Agentic', expectedPeople: 2 },
  { id: '6addb45ce5b176187cb4b860', query: 'React', expectedPeople: 1 },
];
const CASES = MAIN_EVENTS ? [
  'Anonymous Events shows the featured picks and a Google sign-in, without directory controls or member API requests',
  'Anonymous Add people sign-in preserves typed mode and the filtered feed return path',
  'Anonymous event-scoped People sign-in preserves event and people search filters',
  'Signed-in main Events preserves the reference layout and header actions without row capture buttons',
  'Header Add people opens typed capture, preserves feed return filters, and closes without saving',
  'People navigation opens all retained people on the separate People page',
  'Existing direct People route preserves its real event scope and displays Preview Alex',
  'Header My card opens and closes without losing the filtered Events return path',
  'Main Events tablet and touch phone layouts fit while People stays a separate route',
  'Main Events infinite pagination and list/grid switching use the real event feed',
] : [
  'Anonymous Explore shows the featured picks and a Google sign-in without member API requests',
  'Anonymous Add people sign-in preserves typed mode and the filtered feed return path',
  'Anonymous event-scoped People sign-in preserves event and people search filters',
  'Signed-in Explore uses the full feed width and the header actions are ordered and reachable',
  'Header Add people opens typed capture, preserves feed return filters, and closes without saving',
  'People navigation opens all retained people on the separate People page',
  'Event People link preserves its real event scope and displays Preview Alex',
  'Event Scan action reuses an existing owned folder and returns to the feed',
  'Tablet and phone headers fit without overlap; People remains a separate route',
];

function safeError(error) {
  return String(error?.message || error).replace(/mongodb(?:\+srv)?:\/\/\S+/gi, '[database URL redacted]')
    .replace(/(?:authjs|next-auth)\.[\w.-]+=[^\s;]+/gi, '[cookie redacted]').slice(0, 1800);
}

async function until(probe, label, timeout = 90_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await probe()) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out: ${label}`);
}

function verifyServer(baseURL) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(ROOT, 'node_modules/tsx/dist/cli.mjs'),
      path.join(ROOT, 'scripts/diag-hobnob-people.ts'), '--verify-server-only'], {
      cwd: ROOT, env: { ...process.env, PULSEBLR_BASE_URL: baseURL }, stdio: 'inherit', windowsHide: true,
    });
    const timer = setTimeout(() => { child.kill(); reject(new Error('Isolated database/server canary timed out')); }, 120_000);
    child.once('error', () => { clearTimeout(timer); reject(new Error('Could not start the isolated server canary')); });
    child.once('exit', code => {
      clearTimeout(timer);
      if (code === 0) resolve(); else reject(new Error('Isolated database/server canary failed'));
    });
  });
}

async function localSession(api, baseURL, loginBase, email = EMAIL) {
  assert(email === EMAIL || /^main-card-qa-[a-f0-9-]+@pulseblr\.test$/.test(email), 'Only declared local test actors are allowed');
  const csrfResponse = await api.get(loginBase + '/api/auth/csrf');
  assert(csrfResponse.ok(), 'CSRF endpoint failed');
  const { csrfToken } = await csrfResponse.json();
  await api.post(loginBase + '/api/auth/callback/dev-login', {
    form: { email, csrfToken, callbackUrl: loginBase, json: 'true' }, maxRedirects: 0,
  });
  const response = await api.get(baseURL + '/api/auth/session');
  const session = await response.json();
  assert.equal(session.user?.id, `devlogin:${email}`, 'Refusing a session outside the declared local test actor');
}

async function main() {
  if (!process.argv.includes('--run')) {
    console.log(JSON.stringify({ mode: 'plan-only', browserLaunched: false, databaseConnected: false,
      command: `node scripts/diag-clean-explore.js --run${MAIN_EVENTS ? ' --main-events' : BUILT_PREVIEW ? ' --built-preview' : ''}`, database: DATABASE, account: EMAIL,
      modeRequested: MAIN_EVENTS ? 'main-events-built-preview' : BUILT_PREVIEW ? 'built-preview' : 'development',
      baseURL: BUILT_PREVIEW ? 'http://localhost:3208' : 'http://localhost:3207',
      loginBase: 'http://localhost:3207',
      cases: CASES, writes: MAIN_EVENTS
        ? 'Retained Local Review stays read-only. If its card needs initialization, one absent-before randomUUID card-test User may be initialized and exactly removed; no contact/folder/People/tracker writes'
        : 'Only dev-login and the existing exact disposable server canary; no saved user-record writes',
      exclusions: ['No physical camera or QR decoding', 'No Google OAuth', 'No production service-worker or performance claim'],
      output: path.relative(ROOT, OUTPUT).replace(/\\/g, '/') }, null, 2));
    return;
  }
  require('tsx/cjs');
  require('./load-env.ts');
  const { safeCallbackUrl } = require('../lib/auth-callback-url.ts');
  const { isCardProfileId } = require('../lib/cards/profile-id.ts');
  const baseURL = process.env.PULSEBLR_BASE_URL || (BUILT_PREVIEW ? 'http://localhost:3208' : 'http://localhost:3207');
  const loginBase = BUILT_PREVIEW ? 'http://localhost:3207' : baseURL;
  const origin = new URL(baseURL);
  assert(origin.protocol === 'http:' && origin.hostname === 'localhost' && origin.pathname === '/' &&
    !origin.username && !origin.password && !origin.search && !origin.hash, 'Only an HTTP localhost origin is allowed');
  if (BUILT_PREVIEW) assert.notEqual(origin.origin, loginBase, 'Built preview must use a separate origin from development login');
  const uri = process.env.MONGODB_URI;
  assert(uri, 'An explicit isolated MONGODB_URI is required');
  const databaseURL = new URL(uri);
  assert.equal(decodeURIComponent(databaseURL.pathname.slice(1)), DATABASE, 'Refusing any other database');
  assert(!databaseURL.searchParams.has('dbName'), 'Database name override is not allowed');
  await verifyServer(baseURL);
  if (loginBase !== baseURL) await verifyServer(loginBase);

  const { MongoClient, ObjectId } = require('mongodb');
  const { chromium, request } = require('playwright');
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 15_000 });
  await client.connect();
  const db = client.db(DATABASE);
  const retainedUser = await db.collection('users').findOne({ googleId: USER_ID, email: EMAIL });
  if (!retainedUser) {
    await client.close();
    throw new Error('Retained Local Review must already exist');
  }
  const report = { startedAt: new Date().toISOString(), mode: MAIN_EVENTS ? 'main-events-built-preview' : BUILT_PREVIEW ? 'built-preview' : 'development',
    baseURL, loginBase, database: DATABASE, account: EMAIL,
    expectedBuildId: BUILT_PREVIEW && fs.existsSync(path.join(ROOT, '.next/BUILD_ID'))
      ? fs.readFileSync(path.join(ROOT, '.next/BUILD_ID'), 'utf8').trim() : null,
    guard: 'Fresh existing isolated database/server canary passed on every target/login origin before sign-in or reads',
    cases: [], readiness: [], layouts: [], mainLayoutChecks: [], eventPayloads: [], requests: [], responses: [], authResponses: [], consoleErrors: [], pageErrors: [],
    networkFailures: [], failedToParse: [], navigations: [], scripts: [], scriptTransfers: [], screenshots: [], warmup: [], forbiddenMutations: [],
    exclusions: ['No physical camera or QR decoding; media permission is not granted', 'No Google OAuth',
      'No production performance or service-worker verification'], passed: false };
  if (MAIN_EVENTS) report.ownerCardReadSafe = !!retainedUser.card?.token && isCardProfileId(retainedUser.card?.profileId);
  const owned = ['contacts', 'folders', 'people', 'interactions', 'trackerentries'];
  async function snapshot() {
    const rows = {};
    const counts = {};
    for (const collection of owned) {
      rows[collection] = await db.collection(collection).find({ userId: USER_ID }).sort({ _id: 1 }).toArray();
      counts[collection] = rows[collection].length;
    }
    rows.card = (await db.collection('users').findOne({ googleId: USER_ID }, { projection: { card: 1 } }))?.card;
    return { sha256: createHash('sha256').update(JSON.stringify(rows)).digest('hex'), counts };
  }
  let before;
  try { before = await snapshot(); } catch (error) { await client.close(); throw error; }
  report.before = before;
  let browser;
  let warm;
  let page;
  let context;
  let phase = 'preflight';
  let runTimer;
  let cardActor;
  const pending = new Set();
  const track = promise => { pending.add(promise); promise.finally(() => pending.delete(promise)).catch(() => {}); };
  const relativeURL = raw => {
    const u = new URL(raw);
    return u.origin === origin.origin ? u.pathname + u.search : u.origin + u.pathname;
  };
  const requestPage = req => { try { return req.frame().url(); } catch { return null; } };
  function diskLayoutDigests(url, body) {
    const route = new URL(url).pathname;
    if (!route.startsWith('/_next/')) return [];
    const suffix = decodeURIComponent(route.slice('/_next/'.length));
    if (suffix.split(/[\\/]/).includes('..')) return [];
    const matches = [];
    for (const directory of fs.readdirSync(ROOT, { withFileTypes: true }).filter(item => item.isDirectory() && item.name.startsWith('.next'))) {
      for (const prefix of ['', 'dev']) {
        const filename = path.join(ROOT, directory.name, prefix, suffix);
        if (!fs.existsSync(filename) || !fs.statSync(filename).isFile()) continue;
        const data = fs.readFileSync(filename);
        const hash = value => createHash('sha256').update(value).digest('hex');
        matches.push({ path: path.relative(ROOT, filename).replace(/\\/g, '/'), bytes: data.length, sha256: hash(data),
          deliveredBytesAreFullFilePrefix: body.length < data.length && hash(body) === hash(data.subarray(0, body.length)) });
      }
    }
    return matches;
  }
  async function watch(ctx, actor) {
    ctx.on('request', req => {
      if (new URL(req.url()).origin !== origin.origin || !new URL(req.url()).pathname.startsWith('/api/')) return;
      const entry = { actor, phase, at: new Date().toISOString(), pageURL: requestPage(req), method: req.method(), path: relativeURL(req.url()) };
      report.requests.push(entry);
      if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method()) && /^\/api\/(?:people|contacts|folders|tracker|me\/card)(?:\/|\?|$)/.test(entry.path)) {
        report.forbiddenMutations.push(entry);
      }
    });
    ctx.on('requestfailed', req => report.networkFailures.push({ actor, phase, at: new Date().toISOString(), pageURL: requestPage(req), path: relativeURL(req.url()),
      kind: req.resourceType(), error: req.failure()?.errorText, navigationAbort: /ERR_ABORTED/.test(req.failure()?.errorText || '') }));
    ctx.on('response', res => {
      if (res.status() >= 400) report.responses.push({ actor, phase, path: relativeURL(res.url()), status: res.status() });
      if (res.request().resourceType() === 'script') report.scripts.push({ actor, phase, at: new Date().toISOString(),
        path: relativeURL(res.url()), status: res.status() });
      if (MAIN_EVENTS && new URL(res.url()).pathname === '/api/events') {
        const entry = { actor, phase, at: new Date().toISOString(), path: relativeURL(res.url()), status: res.status() };
        report.eventPayloads.push(entry);
        track(res.json().then(body => {
          entry.total = body.pagination?.total;
          entry.page = body.pagination?.page;
          entry.hasMore = body.pagination?.hasMore;
          entry.eventIds = body.events?.map(event => event._id);
        }).catch(error => { entry.bodyError = safeError(error); }));
      }
      if (new URL(res.url()).pathname === '/api/auth/session') {
        const entry = { actor, phase, at: new Date().toISOString(), pageURL: requestPage(res.request()), status: res.status() };
        report.authResponses.push(entry);
        track(res.json().then(body => { entry.hasUserId = !!body?.user?.id; })
          .catch(error => { entry.bodyError = safeError(error); }));
      }
      if (res.request().resourceType() === 'script' && new URL(res.url()).pathname.endsWith('/app/layout.js')) {
        const entry = { actor, phase, at: new Date().toISOString(), pageURL: requestPage(res.request()),
          path: relativeURL(res.url()), status: res.status(), contentLength: res.headers()['content-length'] ?? null };
        report.scriptTransfers.push(entry);
        track((async () => {
          try {
            const failure = await res.finished();
            entry.finishedAt = new Date().toISOString();
            entry.finishError = failure ? safeError(failure) : null;
            const body = await res.body();
            entry.bytes = body.length;
            entry.sha256 = createHash('sha256').update(body).digest('hex');
            entry.disk = diskLayoutDigests(res.url(), body);
          } catch (error) { entry.bodyError = safeError(error); }
        })());
      }
    });
    ctx.on('page', current => {
      current.setDefaultTimeout(90_000);
      current.setDefaultNavigationTimeout(90_000);
      current.on('framenavigated', frame => {
        if (frame === current.mainFrame()) report.navigations.push({ actor, phase, at: new Date().toISOString(), url: frame.url() });
      });
      current.on('console', message => { if (message.type() === 'error') report.consoleErrors.push({ actor, phase,
        at: new Date().toISOString(), pageURL: current.url(), text: safeError(message.text()), location: message.location() }); });
      current.on('pageerror', error => report.pageErrors.push({ actor, phase, at: new Date().toISOString(),
        pageURL: current.url(), text: safeError(error.stack || error) }));
      track((async () => {
        const cdp = await ctx.newCDPSession(current);
        await cdp.send('Debugger.enable');
        cdp.on('Debugger.scriptFailedToParse', detail => {
          const entry = { actor, phase, at: new Date().toISOString(), pageURL: current.url(), url: detail.url,
            line: detail.startLine, column: detail.startColumn, engineHash: detail.hash };
          report.failedToParse.push(entry);
          track(cdp.send('Debugger.getScriptSource', { scriptId: detail.scriptId }).then(({ scriptSource }) => {
            entry.bytes = Buffer.byteLength(scriptSource);
            entry.sha256 = createHash('sha256').update(scriptSource).digest('hex');
            entry.disk = diskLayoutDigests(detail.url, Buffer.from(scriptSource));
          }).catch(error => { entry.sourceError = safeError(error); }));
        });
      })().catch(error => report.pageErrors.push({ actor, phase, instrumentation: safeError(error) })));
    });
  }
  const eventFrames = () => MAIN_EVENTS ? page.locator('main a[href^="/events/"]').filter({ visible: true })
    : page.locator('#workspace-events [data-workspace-event]');
  const personRows = () => page.getByRole('list', { name: 'People', exact: true }).locator(':scope > li');
  async function homeReady(label) {
    const started = Date.now();
    try {
      const skeletons = () => MAIN_EVENTS ? page.locator('main .skeleton').filter({ visible: true }) : page.locator('#workspace-events .skeleton');
      await until(async () => await eventFrames().count() > 0 && await skeletons().count() === 0,
        'Real event rows finish loading');
      assert.equal(await page.locator('#workspace-people').count(), 0, 'Explore must not mount a People sidebar');
      assert.equal(await page.getByRole('heading', { name: "People you've met", exact: true }).count(), 0);
    } finally { report.readiness.push({ label, durationMs: Date.now() - started, eventRows: await eventFrames().count(),
      countKind: MAIN_EVENTS ? 'visible event links' : 'event frames' }); }
  }
  async function peopleReady(label, minimum = 1) {
    const started = Date.now();
    try {
      await page.getByRole('heading', { level: 1, name: 'People', exact: true }).waitFor({ state: 'visible' });
      await until(async () => await personRows().count() >= minimum &&
        await page.locator('main .skeleton').count() === 0, 'Private People rows finish loading');
    } finally { report.readiness.push({ label, durationMs: Date.now() - started,
      personRows: await personRows().count() }); }
  }
  async function checkPeopleFilters(eventId = '') {
    await page.getByRole('button', { name: /^Filters/ }).click();
    const filters = page.getByRole('dialog', { name: 'Filter people', exact: true });
    assert.equal(await filters.getByRole('combobox', { name: 'Where you met', exact: true }).inputValue(), '');
    assert.equal(await filters.getByRole('combobox', { name: 'Linked event', exact: true }).inputValue(), eventId);
    await filters.getByRole('button', { name: 'Show people', exact: true }).click();
    await filters.waitFor({ state: 'hidden' });
  }
  async function visible(locator) {
    await locator.waitFor({ state: 'visible' });
    assert(await locator.isVisible(), 'Expected a visible interactive control');
  }
  async function screenshot(name) {
    await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }));
    await page.screenshot({ path: path.join(OUTPUT, name + '.png'), fullPage: false, animations: 'disabled' });
    report.screenshots.push(name + '.png');
  }
  async function headerGeometry(label) {
    const add = page.getByRole('link', { name: 'Add people', exact: true });
    const card = page.getByRole('link', { name: 'My card', exact: true });
    await visible(add);
    await visible(card);
    const addBox = await add.boundingBox();
    const cardBox = await card.boundingBox();
    const geometry = await page.evaluate(mainReference => {
      const rect = element => { const r = element.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width,
        height: r.height, right: r.right, bottom: r.bottom }; };
      const links = [...document.querySelectorAll('header a,nav a')].map(a => ({ text: a.getAttribute('aria-label') || a.textContent.trim(), ...rect(a) }))
        .filter(a => a.width > 0 && a.height > 0 && a.y >= 0 && a.bottom <= 57);
      const section = mainReference ? document.querySelector('main') : document.querySelector('#workspace-events, main');
      return { viewport: innerWidth, maxTouchPoints: navigator.maxTouchPoints, scrollWidth: document.documentElement.scrollWidth,
        bodyScrollWidth: document.body.scrollWidth, links, eventSection: section ? rect(section) : null };
    }, MAIN_EVENTS);
    const overlap = [];
    for (let i = 0; i < geometry.links.length; i++) for (let j = i + 1; j < geometry.links.length; j++) {
      const a = geometry.links[i], b = geometry.links[j];
      if (Math.min(a.right, b.right) - Math.max(a.x, b.x) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y) > 1) overlap.push([a.text, b.text]);
    }
    report.layouts.push({ label, ...geometry, addBox, cardBox, overlappingHeaderLinks: overlap });
    assert(geometry.scrollWidth <= geometry.viewport + 1 && geometry.bodyScrollWidth <= geometry.viewport + 1, 'No horizontal page overflow');
    assert.equal(overlap.length, 0, 'Header links must not overlap');
    assert(addBox && cardBox && addBox.x + addBox.width <= cardBox.x + 1, 'Add people must sit before My card');
    assert(addBox.height >= 44 && addBox.width >= 44 && cardBox.height >= 44 && cardBox.width >= 44, 'Header actions need44px targets');
    if (!MAIN_EVENTS && geometry.viewport === 1280) assert(geometry.eventSection?.width >= 1000, 'Desktop Events should use the available feed width');
  }
  async function assertMainLayout(label) {
    const heading = page.getByRole('heading', { name: MAIN_HEADLINE, exact: true, level: 1 });
    await visible(heading);
    const hero = heading.locator('xpath=..');
    const q = new URL(page.url()).searchParams.get('q') || '';
    const primary = () => report.eventPayloads.filter(entry => {
      const params = new URL(entry.path, baseURL).searchParams;
      return entry.status === 200 && typeof entry.total === 'number' && params.get('limit') === '30' &&
        (params.get('q') || '') === q && !params.has('spotlight') && !params.has('source') && !params.has('followed');
    }).at(-1);
    await until(() => !!primary(), 'Actual primary event payload is available');
    const countText = await hero.evaluate(element => [...element.querySelectorAll('span')]
      .map(span => span.textContent.replace(/\s+/g, ' ').trim()).find(text => /^[\d,]+ upcoming$/.test(text)) || null);
    assert(countText, 'Main hero should report its loaded upcoming count');
    const uiCount = Number(countText.match(/^[\d,]+/)[0].replace(/,/g, ''));
    assert.equal(uiCount, primary().total, 'Hero count must come from the actual event API');
    const week = page.getByRole('group', { name: 'Narrow the feed to one day', exact: true });
    await visible(week);
    assert.equal(await week.evaluate(element => !!element.closest('details')), false, 'Week ahead must not be hidden in a disclosure');
    const spotlight = page.getByRole('heading', { name: /^(Picked by the editors|Top picks for you|Top picks for networking)$/ });
    await visible(spotlight);
    assert.equal(await spotlight.evaluate(element => !!element.closest('details')), false, 'Spotlight must remain exposed');
    assert.equal(await page.locator('main [data-workspace-event]').count(), 0, 'Main uses ordinary event rows and cards');
    assert.equal(await page.getByRole('link', { name: 'People here', exact: true }).count(), 0, 'No People action on ordinary event rows');
    assert.equal(await page.getByRole('button', { name: 'Scan here', exact: true }).count(), 0, 'No Scan action on ordinary event rows');
    const viewport = await page.evaluate(() => innerWidth);
    let filterRail = null;
    if (viewport >= 1024) {
      const rail = page.locator('main aside').filter({ visible: true });
      await visible(rail);
      await visible(rail.getByRole('heading', { name: 'Format', exact: true }));
      filterRail = await rail.boundingBox();
      assert(filterRail && filterRail.width >= 200, 'Desktop event filters should remain in the rail');
    }
    report.mainLayoutChecks.push({ label, headline: MAIN_HEADLINE, uiCount, apiCount: primary().total,
      apiPath: primary().path, weekTiles: await week.getByRole('button').count(), spotlight: await spotlight.textContent(), filterRail });
  }
  async function runCase(name, fn) {
    phase = name;
    const started = Date.now();
    const beforeURL = page && !page.isClosed() ? page.url() : null;
    try { await fn(); report.cases.push({ name, passed: true, beforeURL,
      afterURL: page && !page.isClosed() ? page.url() : null, durationMs: Date.now() - started }); }
    catch (error) {
      report.cases.push({ name, passed: false, beforeURL, afterURL: page && !page.isClosed() ? page.url() : null,
        durationMs: Date.now() - started, error: safeError(error) });
      if (page && !page.isClosed()) await screenshot('failure-' + report.cases.length).catch(() => {});
    }
    const result = report.cases.at(-1);
    console.log(`${result.passed ? 'PASS' : 'FAIL'} ${name}${result.error ? ': ' + result.error : ''}`);
    fs.writeFileSync(path.join(OUTPUT, 'progress.json'), JSON.stringify({ at: new Date().toISOString(),
      cases: report.cases, navigations: report.navigations, consoleErrors: report.consoleErrors,
      pageErrors: report.pageErrors, failedToParse: report.failedToParse, scriptTransfers: report.scriptTransfers,
      authResponses: report.authResponses }, null, 2) + '\n');
  }
  async function openHome(query = '') {
    const response = await page.goto(baseURL + '/' + query, { waitUntil: 'domcontentloaded' });
    assert(response?.ok(), 'Explore should load successfully');
    await homeReady('Explore ' + query);
  }
  async function filterForEvent(event) {
    await page.locator('#event-search').fill(event.query);
    await until(() => new URL(page.url()).searchParams.get('q') === event.query, 'Search query reaches the URL');
    await visible(MAIN_EVENTS ? page.locator(`main a[href="/events/${event.id}"]`).filter({ visible: true }).first()
      : page.locator(`[data-workspace-event="${event.id}"]`));
    await homeReady('Filtered ' + event.query);
  }
  async function cleanupCardActor() {
    if (!cardActor || cardActor.cleaned) return;
    assert(cardActor.absentBefore && /^main-card-qa-[a-f0-9-]+@pulseblr\.test$/.test(cardActor.email), 'Disposable actor cleanup identity must match');
    const counts = Object.fromEntries(await Promise.all(owned.map(async name =>
      [name, await db.collection(name).countDocuments({ userId: cardActor.userId })])));
    cardActor.ownedRecordCounts = counts;
    await db.collection('users').deleteOne({ googleId: cardActor.userId, email: cardActor.email });
    cardActor.cleaned = !await db.collection('users').findOne({ $or: [{ googleId: cardActor.userId }, { email: cardActor.email }] });
    assert(cardActor.cleaned, 'Exact disposable card-test User must be absent after cleanup');
    assert(Object.values(counts).every(count => count === 0), 'Card test must not create contact/folder/People/tracker records');
  }
  async function checkCardReturn(expectedReturn, shot) {
    await page.getByRole('link', { name: 'My card', exact: true }).click();
    await until(() => new URL(page.url()).pathname === '/card', 'Header My card opens its existing route');
    await until(async () => await page.locator('.skeleton').filter({ visible: true }).count() === 0, 'Existing card settles');
    const close = page.getByRole('link', { name: 'Close card', exact: true });
    await visible(close);
    await until(async () => await close.getAttribute('href') === expectedReturn, 'Card receives the full return path');
    await screenshot(shot);
    await close.click();
    await homeReady('My card returns to Events');
    assert.equal(new URL(page.url()).pathname + new URL(page.url()).search + new URL(page.url()).hash, expectedReturn);
  }

  try {
    fs.mkdirSync(OUTPUT, { recursive: true });
    if (fs.existsSync(path.join(OUTPUT, 'browser-qa.json'))) {
      const previous = path.join(OUTPUT, 'history', new Date().toISOString().replace(/[:.]/g, '-'));
      fs.mkdirSync(previous, { recursive: true });
      for (const entry of fs.readdirSync(OUTPUT, { withFileTypes: true })) {
        if (entry.isFile() && (entry.name.endsWith('.png') || entry.name === 'browser-qa.json')) {
          fs.copyFileSync(path.join(OUTPUT, entry.name), path.join(previous, entry.name));
        }
      }
      report.previousEvidence = path.relative(OUTPUT, previous).replace(/\\/g, '/');
    }
    warm = await request.newContext({ timeout: 90_000 });
    const directoryRoutes = ['/api/events?techOnly=true&limit=1', '/api/events/facets?techOnly=true', '/api/events/calendar'];
    for (const route of ['/api/auth/session', '/api/auth/csrf', '/login', '/', '/scan?mode=type', '/people', '/api/events/preview', ...directoryRoutes]) {
      const started = Date.now();
      const response = await warm.get(baseURL + route);
      await response.body();
      report.warmup.push({ actor: 'anonymous', path: route, status: response.status(), durationMs: Date.now() - started });
      assert.equal(response.status(), directoryRoutes.includes(route) ? 401 : 200, 'Anonymous warmup: ' + route);
    }
    await localSession(warm, baseURL, loginBase);
    let chosen;
    for (const candidate of EVENTS) {
      const eventResponse = await warm.get(`${baseURL}/api/events?techOnly=true&q=${encodeURIComponent(candidate.query)}`);
      assert(eventResponse.ok());
      const result = await eventResponse.json();
      if (result.events?.some(row => row._id === candidate.id)) { chosen = candidate; break; }
    }
    assert(chosen, 'One retained real event must still be in the current feed');
    report.eventContext = chosen;
    const folder = await db.collection('folders').findOne({ userId: USER_ID, eventId: new ObjectId(chosen.id), archivedAt: null });
    assert(folder, 'An existing owned event folder is required for read-only scan routing');
    report.existingFolderId = String(folder._id);
    for (const route of [...directoryRoutes, `/api/people?eventId=${chosen.id}`, `/api/people/facets?eventId=${chosen.id}`, '/api/people/merge',
      '/api/people?limit=100', '/api/folders', '/api/contacts/tags', '/api/me/preferences',
      `/api/folders/for-event?eventId=${chosen.id}`]) {
      const started = Date.now();
      const response = await warm.get(baseURL + route);
      await response.body();
      report.warmup.push({ actor: 'retained-local-review', path: route, status: response.status(), durationMs: Date.now() - started });
      assert(response.ok(), 'Owned warmup failed: ' + route);
    }
    const cookies = (await warm.storageState()).cookies;
    await warm.dispose();
    warm = null;
    browser = await chromium.launch({ headless: true });
    runTimer = setTimeout(() => void browser.close(), 10 * 60_000);
    const anonymous = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
    await watch(anonymous, 'anonymous');
    page = await anonymous.newPage();
    await runCase(CASES[0], async () => {
      const filter = new URLSearchParams({ q: chosen.query });
      const [preview, landing] = await Promise.all([
        page.waitForResponse(res => new URL(res.url()).pathname === '/api/events/preview'),
        page.goto(`${baseURL}/?${filter}#workspace-people`, { waitUntil: 'domcontentloaded' }),
      ]);
      assert(landing?.ok() && preview.ok(), 'Guest landing and featured API load');
      const { events, total } = await preview.json();
      assert(events.length > 0 && events.length <= 2 && total >= events.length, 'Guest fixture has one or two featured events');
      const featured = page.getByRole('region', { name: 'Featured in Bengaluru', exact: true });
      await visible(featured);
      await headerGeometry('anonymous1280');
      const links = featured.getByRole('heading').getByRole('link');
      assert.deepEqual(await links.evaluateAll(nodes => nodes.map(a => a.getAttribute('href'))), events.map(e => '/events/' + e._id));
      await visible(page.getByRole('button', { name: 'Continue with Google', exact: true }));
      assert.equal(await page.locator('#event-search, #workspace-people').count(), 0);
      assert.notEqual(new URL(page.url()).hash, '#workspace-people', 'Remove the obsolete Home People anchor');
      const memberRequests = report.requests.filter(entry => {
        const path = new URL(entry.path, baseURL).pathname;
        return entry.actor === 'anonymous' && (directoryRoutes.some(route => route.split('?')[0] === path) ||
          /^\/api\/(?:people|contacts|folders)(?:\/|$)/.test(path));
      });
      assert.equal(memberRequests.length, 0, 'Guest landing must not request the directory or People data');
      await screenshot('anonymous-home-1280');
    });
    await runCase(CASES[1], async () => {
      const home = new URL(page.url());
      assert.equal(home.searchParams.get('q'), chosen.query, 'Incoming directory filters survive on the guest landing page');
      const expectedReturn = home.pathname + home.search + home.hash;
      await page.getByRole('link', { name: 'Add people', exact: true }).click();
      await visible(page.getByRole('heading', { name: 'Sign in to continue', exact: true }));
      await page.getByRole('link', { name: 'Sign in with Google', exact: true }).click();
      await until(() => new URL(page.url()).pathname === '/login', 'Gate opens the local sign-in page');
      const callback = new URL(safeCallbackUrl(new URL(page.url()).searchParams.get('callbackUrl')), baseURL);
      assert.equal(callback.pathname, '/scan');
      assert.equal(callback.searchParams.get('mode'), 'type');
      assert.equal(safeCallbackUrl(callback.searchParams.get('returnTo')), expectedReturn);
      report.anonymousTypedCallback = callback.pathname + callback.search;
      await screenshot('anonymous-typed-sign-in-return');
    });
    await runCase(CASES[2], async () => {
      page = await anonymous.newPage();
      const params = new URLSearchParams({ eventId: chosen.id, q: 'Preview Alex', sort: 'name' });
      const response = await page.goto(`${baseURL}/people?${params}`, { waitUntil: 'domcontentloaded' });
      assert(response?.ok());
      await visible(page.getByRole('heading', { name: 'Sign in to continue', exact: true }));
      await page.getByRole('link', { name: 'Sign in with Google', exact: true }).click();
      await until(() => new URL(page.url()).pathname === '/login', 'Scoped People gate opens local sign-in');
      const callback = new URL(safeCallbackUrl(new URL(page.url()).searchParams.get('callbackUrl')), baseURL);
      assert.equal(callback.pathname, '/people');
      assert.equal(callback.searchParams.get('eventId'), chosen.id);
      assert.equal(callback.searchParams.get('q'), 'Preview Alex');
      assert.equal(callback.searchParams.get('sort'), 'name');
      report.anonymousPeopleCallback = callback.pathname + callback.search;
      await screenshot('anonymous-people-sign-in-return');
    });
    await anonymous.close();

    context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
    await context.grantPermissions([], { origin: baseURL });
    await context.addCookies(cookies);
    await watch(context, 'retained-local-review');
    page = await context.newPage();
    await runCase(CASES[3], async () => {
      await openHome();
      await visible(page.locator('a[href="/dashboard"]'));
      await headerGeometry('signed-in1280');
      if (MAIN_EVENTS) await assertMainLayout('signed-in-main');
      const peopleRequests = report.requests.filter(entry => entry.phase === phase && /^\/api\/(?:people|contacts|folders)(?:\/|\?|$)/.test(entry.path));
      assert.equal(peopleRequests.length, 0, 'Signed-in Explore should no longer load the removed People panel');
      await screenshot('home-1280');
    });
    await runCase(CASES[4], async () => {
      await filterForEvent(chosen);
      const beforeURL = new URL(page.url());
      const expectedReturn = beforeURL.pathname + beforeURL.search + beforeURL.hash;
      await page.getByRole('link', { name: 'Add people', exact: true }).click();
      await until(() => new URL(page.url()).pathname === '/scan', 'Header opens scanner');
      const location = new URL(page.url());
      assert.equal(location.searchParams.get('mode'), 'type');
      const returnPath = safeCallbackUrl(location.searchParams.get('returnTo'));
      assert.equal(returnPath, expectedReturn);
      assert(!returnPath.includes('#workspace-people'), 'No obsolete People anchor in return path');
      const name = page.getByRole('textbox', { name: 'Name', exact: true });
      await until(async () => await name.isVisible() || await page.getByRole('button', { name: 'Not at an event', exact: true }).first().isVisible(), 'Typed capture or explicit context choice');
      if (!await name.isVisible()) await page.getByRole('button', { name: 'Not at an event', exact: true }).first().click();
      await visible(name);
      await screenshot('typed-capture-without-saving');
      await page.keyboard.press('Escape');
      await page.getByRole('link', { name: 'Close the scanner', exact: true }).click();
      await homeReady('Capture close returns to feed');
      assert.equal(new URL(page.url()).pathname + new URL(page.url()).search + new URL(page.url()).hash, expectedReturn);
    });
    await runCase(CASES[5], async () => {
      if (new URL(page.url()).pathname !== '/') await openHome();
      await page.getByRole('link', { name: 'People', exact: true }).click();
      await until(() => new URL(page.url()).pathname === '/people', 'People navigation commits its route');
      assert.equal(new URL(page.url()).pathname, '/people');
      await peopleReady('All retained People', 3);
      assert.equal(await personRows().count(), 3);
      await checkPeopleFilters();
      await visible(page.getByText('Preview Alex', { exact: true }));
      await visible(page.getByText('Preview Sam', { exact: true }));
      await visible(page.getByText('Preview Coffee Guest', { exact: true }));
      await screenshot('people-1280');
      await page.getByRole('link', { name: HOME_LABEL, exact: true }).click();
      await homeReady('Explore from People');
      await filterForEvent(chosen);
    });
    await runCase(CASES[6], async () => {
      if (new URL(page.url()).pathname !== '/') await openHome();
      await filterForEvent(chosen);
      if (MAIN_EVENTS) {
        const response = await page.goto(`${baseURL}/people?${new URLSearchParams({ eventId: chosen.id })}`, { waitUntil: 'domcontentloaded' });
        assert(response?.ok(), 'Existing event-scoped People route should load');
      } else await page.locator(`[data-workspace-event="${chosen.id}"]`).getByRole('link', { name: 'People here', exact: true }).click();
      await until(() => new URL(page.url()).pathname === '/people', 'Event People link opens People');
      assert.equal(new URL(page.url()).searchParams.get('eventId'), chosen.id);
      await peopleReady('Event-scoped People', chosen.expectedPeople);
      assert.equal(await personRows().count(), chosen.expectedPeople);
      await checkPeopleFilters(chosen.id);
      await visible(page.getByText('Preview Alex', { exact: true }));
      await screenshot('event-people-1280');
      await page.getByRole('link', { name: HOME_LABEL, exact: true }).click();
      await homeReady('Explore after scoped People');
      await filterForEvent(chosen);
    });
    await runCase(CASES[7], async () => {
      if (new URL(page.url()).pathname !== '/') await openHome();
      await filterForEvent(chosen);
      const home = new URL(page.url());
      if (MAIN_EVENTS) {
        const retainedPage = page;
        let cardContext;
        const expectedReturn = home.pathname + home.search + home.hash;
        try {
          if (!report.ownerCardReadSafe) {
            const email = `main-card-qa-${randomUUID()}@pulseblr.test`;
            const userId = `devlogin:${email}`;
            assert(!await db.collection('users').findOne({ $or: [{ googleId: userId }, { email }] }), 'Disposable card actor must be absent before sign-in');
            cardActor = { email, userId, absentBefore: true, cleaned: false,
              exception: 'Parent explicitly allowed one exact disposable User/card initialization when retained-card GET would mutate it; no saved records may be created' };
            report.disposableCardActor = cardActor;
            const cardLogin = await request.newContext({ timeout: 90_000 });
            try {
              await localSession(cardLogin, baseURL, loginBase, email);
              cardContext = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
              await cardContext.addCookies((await cardLogin.storageState()).cookies);
            } finally { await cardLogin.dispose(); }
            await watch(cardContext, 'disposable-card-test');
            page = await cardContext.newPage();
            await openHome(home.search);
          }
          await checkCardReturn(expectedReturn, 'my-card-filtered-return');
          await page.getByRole('link', { name: HOME_LABEL, exact: true }).click();
          await homeReady('Unfiltered Events before My card');
          await until(() => new URL(page.url()).pathname + new URL(page.url()).search === '/', 'Explicit root return starts at unfiltered Events');
          await checkCardReturn('/', 'my-card-root-return');
        } finally {
          if (cardContext) await cardContext.close();
          page = retainedPage;
          await cleanupCardActor();
        }
        return;
      }
      await page.locator(`[data-workspace-event="${chosen.id}"]`).getByRole('button', { name: 'Scan here', exact: true }).click();
      await until(() => new URL(page.url()).pathname === '/scan', 'Event Scan opens scanner');
      const location = new URL(page.url());
      assert.equal(location.searchParams.get('folderId'), String(folder._id));
      assert(!safeCallbackUrl(location.searchParams.get('returnTo')).includes('#workspace-people'));
      await visible(page.getByRole('link', { name: 'Close the scanner', exact: true }));
      await page.getByRole('link', { name: 'Close the scanner', exact: true }).click();
      await homeReady('Event Scan returns to feed');
      const returned = new URL(page.url());
      assert.equal(returned.pathname, '/');
      assert.equal(returned.searchParams.get('q'), home.searchParams.get('q'));
    });
    await runCase(CASES[8], async () => {
      if (new URL(page.url()).pathname !== '/') await openHome();
      await page.setViewportSize({ width: 768, height: 900 });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
      await homeReady('Responsive768');
      await headerGeometry('home768');
      await screenshot('home-768');
      const homeQuery = new URL(page.url()).search;
      const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true,
        isMobile: true, serviceWorkers: 'block' });
      await phone.grantPermissions([], { origin: baseURL });
      await phone.addCookies(await context.cookies());
      await watch(phone, 'retained-local-review-phone');
      page = await phone.newPage();
      await openHome(homeQuery);
      for (const width of [390, 375, 320]) {
        await page.setViewportSize({ width, height: 844 });
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
        await homeReady('Responsive ' + width);
        await headerGeometry('home' + width);
        await screenshot('home-' + width);
      }
      await page.setViewportSize({ width: 390, height: 844 });
      await page.getByRole('link', { name: 'People', exact: true }).tap();
      await peopleReady('Mobile separate People', 3);
      assert.equal(new URL(page.url()).pathname, '/people');
      const firstRow = await personRows().first().boundingBox();
      assert(firstRow && firstRow.y >= 0 && firstRow.y + firstRow.height <= page.viewportSize().height,
        'The first complete contact should be visible on arrival');
      const dimensions = await page.evaluate(() => ({ viewport: innerWidth, scrollWidth: document.documentElement.scrollWidth }));
      report.layouts.push({ label: 'people390', ...dimensions });
      assert(dimensions.scrollWidth <= dimensions.viewport + 1, 'Separate mobile People page must fit');
      await screenshot('people-390');
    });
    if (MAIN_EVENTS) await runCase(CASES[9], async () => {
      page = context.pages()[0];
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.getByRole('link', { name: HOME_LABEL, exact: true }).click();
      await homeReady('Unfiltered main Events for pagination');
      await until(() => !new URL(page.url()).searchParams.has('q'), 'Events navigation clears the previous search');
      const eventIds = () => page.locator('main a[href^="/events/"]').filter({ visible: true }).evaluateAll(links =>
        [...new Set(links.map(link => new URL(link.href).pathname))]);
      const beforeIds = await eventIds();
      const firstPage = report.eventPayloads.filter(entry => entry.page === 1 && entry.total > 30 &&
        !new URL(entry.path, baseURL).searchParams.has('q') && new URL(entry.path, baseURL).searchParams.get('limit') === '30').at(-1);
      assert(firstPage?.hasMore, 'Real unfiltered feed should have another page to load');
      await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }));
      await until(async () => (await eventIds()).length > beforeIds.length, 'Infinite pager appends real event links');
      report.mainPagination = { beforeUniqueEvents: beforeIds.length, afterUniqueEvents: (await eventIds()).length,
        actualPages: report.eventPayloads.filter(entry => entry.page > 1).map(entry => ({ path: entry.path, page: entry.page, received: entry.eventIds?.length })) };
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await filterForEvent(chosen);
      const grid = page.getByRole('button', { name: 'Grid view', exact: true });
      await grid.click();
      await until(() => new URL(page.url()).searchParams.get('view') === 'grid', 'Grid mode reaches the URL');
      assert.equal(await grid.getAttribute('aria-pressed'), 'true');
      const cards = page.locator('main article.group.flex-col').filter({ visible: true });
      await until(async () => await cards.count() > 0, 'Actual grid cards render');
      await homeReady('Grid mode uses real event data');
      await screenshot('main-grid-1280');
      await page.getByRole('button', { name: 'Schedule view', exact: true }).click();
      await until(() => new URL(page.url()).searchParams.get('view') !== 'grid', 'Schedule mode reaches the URL');
      await homeReady('Schedule mode uses real event data');
      await screenshot('main-schedule-1280');
    });
    report.imageFailures = await page.locator('img').evaluateAll(images => images.filter(image => image.complete && image.naturalWidth === 0 &&
      image.getBoundingClientRect().width > 0).map(image => ({ alt: image.alt, path: new URL(image.currentSrc || image.src, location.href).pathname })));
  } catch (error) { report.fatal = safeError(error); }
  finally {
    clearTimeout(runTimer);
    if (browser) await browser.close().catch(() => {});
    if (warm) await warm.dispose().catch(() => {});
    await Promise.allSettled([...pending]);
    try {
      await cleanupCardActor();
      report.after = await snapshot();
      report.userRecordsAndCardUnchanged = report.before.sha256 === report.after.sha256;
    } catch (error) { report.snapshotError = safeError(error); }
    await client.close();
    report.finishedAt = new Date().toISOString();
    report.assetMode = { scriptResponses: report.scripts.length, developmentEntrypoints: report.scripts.filter(item =>
      /\/(?:app\/layout|app\/page|main-app|webpack)\.js(?:\?|$)/.test(item.path)).map(item => item.path) };
    report.health = { consoleErrors: report.consoleErrors.length, pageErrors: report.pageErrors.length,
      failedParses: report.failedToParse.length, badResponses: report.responses.length,
      unexpectedNetworkFailures: report.networkFailures.filter(item => !item.navigationAbort).length,
      imageFailures: report.imageFailures?.length ?? 0 };
    report.passed = !report.fatal && report.cases.length === CASES.length && report.cases.every(item => item.passed) &&
      report.userRecordsAndCardUnchanged && report.forbiddenMutations.length === 0 && Object.values(report.health).every(value => value === 0);
    fs.mkdirSync(OUTPUT, { recursive: true });
    fs.writeFileSync(path.join(OUTPUT, 'browser-qa.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ passed: report.passed, cases: report.cases.map(({ name, passed }) => ({ name, passed })),
      health: report.health, userRecordsAndCardUnchanged: report.userRecordsAndCardUnchanged,
      forbiddenMutations: report.forbiddenMutations.length, report: path.relative(ROOT, path.join(OUTPUT, 'browser-qa.json')) }, null, 2));
    if (!report.passed) process.exitCode = 1;
  }
}

main().catch(error => {
  fs.mkdirSync(OUTPUT, { recursive: true });
  const observedAt = new Date().toISOString();
  fs.writeFileSync(path.join(OUTPUT, `setup-failure-${observedAt.replace(/[:.]/g, '-')}.json`), JSON.stringify({
    observedAt, error: safeError(error), stage: 'Outside browser case handling; see command output',
  }, null, 2) + '\n');
  console.error(safeError(error));
  process.exitCode = 1;
});
