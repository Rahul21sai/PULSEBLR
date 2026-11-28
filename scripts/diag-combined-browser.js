/* Run explicitly: node scripts/diag-combined-browser.js --run
 * Default invocation prints the contract and never connects, signs in, or launches a browser.
 */
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');

const ROOT = path.resolve(__dirname, '..');
const OUTPUT = path.join(ROOT, 'docs/verification/combined-workspace');
const DATABASE = 'pulseblr_hobnob_20261027';
const EMAIL = 'workspace-browser-qa@pulseblr.test';
const USER_ID = `devlogin:${EMAIL}`;
const PERSON_NAME = 'Workspace QA Ada';
const EVENTS = [
  { key: 'react', id: '6addb45ce5b176187cb4b860', query: 'React' },
  { key: 'agentic', id: '6ad5cf28dbec857d6821d2b3', query: 'Agentic' },
  { key: 'okta', id: '6ac8b4b720deb7fbf3456654', query: 'Okta' },
];
const READ_ONLY_PAGE_SHELLS = ['/login', '/card', '/scan?mode=type', '/people', '/tracker', '/settings',
  '/calendar', '/folders', '/add-event', `/events/${EVENTS[0].id}`];
const CASES = [
  'Anonymous: both sections mount, public imported events render, zero private API requests',
  'Desktop: event selection/clear preserve feed and people query namespaces without folder writes',
  'Keyboard: contextual Add person confirmation, focus trap/return, Cancel creates no folder',
  'Typed capture: explicitly create folder, review synthetic name, save through real API, return to Person',
  'Durable paths: reload and My card close retain selected event and both query namespaces',
  'Mobile: real Okta selection, both sections remain mounted, anchors, no body overflow, reduced motion',
  'Offline recovery: People failure is distinct from empty, Events remain usable, real retry recovers',
  'Race: delayed unmodified real event response cannot replace a newer Agentic selection',
  'Invalid event selection remains explicit until cleared',
];

function loadEnv() {
  require('tsx/cjs');
  require('./load-env.ts');
}

function verifyServer(baseURL) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(ROOT, 'node_modules/tsx/dist/cli.mjs'),
      path.join(ROOT, 'scripts/diag-hobnob-people.ts'), '--verify-server-only'], {
      cwd: ROOT, env: { ...process.env, PULSEBLR_BASE_URL: baseURL }, stdio: 'inherit', windowsHide: true,
    });
    const timer = setTimeout(() => { child.kill(); reject(new Error('Existing database/server canary timed out')); }, 120_000);
    child.once('error', () => { clearTimeout(timer); reject(new Error('Existing database/server canary could not start')); });
    child.once('exit', code => { clearTimeout(timer); code === 0 ? resolve() : reject(new Error('Existing database/server canary failed')); });
  });
}

function safeError(error) {
  return String(error?.message || error).replace(/mongodb(?:\+srv)?:\/\/\S+/gi, '[database URL redacted]')
    .replace(/(?:authjs|next-auth)\.[\w.-]+=[^\s;]+/gi, '[cookie redacted]').slice(0, 900);
}

async function until(probe, label, timeout = 20_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await probe()) return;
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out: ${label}`);
}

async function localSession(context, baseURL, email) {
  assert([EMAIL, 'local-review@pulseblr.test'].includes(email), 'Only named local test actors are allowed');
  const api = context.request || context;
  const csrf = await api.get(`${baseURL}/api/auth/csrf`);
  assert(csrf.ok(), 'CSRF endpoint failed');
  const { csrfToken } = await csrf.json();
  await api.post(`${baseURL}/api/auth/callback/dev-login`, {
    form: { email, csrfToken, callbackUrl: baseURL, json: 'true' }, maxRedirects: 0,
  });
  const session = await (await api.get(`${baseURL}/api/auth/session`)).json();
  assert.equal(session.user?.id, `devlogin:${email}`, 'Refusing a session outside the named local test actor');
}

async function warmReadRoutes(api, baseURL, endpoints, records, actor) {
  for (const endpoint of endpoints) {
    const start = Date.now();
    const response = await api.get(baseURL + endpoint, { timeout: 90_000 });
    await response.body();
    records.push({ path: endpoint, actor, status: response.status(), durationMs: Date.now() - start });
    assert(response.ok(), `Read-only warmup failed: ${endpoint}`);
    console.log(`WARM GET ${endpoint}: ${response.status()}`);
  }
}

async function waitForReviewWorkspace(page, result, label) {
  const started = Date.now();
  const timeoutMs = 90_000;
  try {
    await page.locator('#workspace-people').getByRole('heading', { name: "People you've met", exact: true })
      .waitFor({ state: 'visible', timeout: timeoutMs });
    await until(async () => {
      const [eventRows, eventSkeletons, peopleSkeletons] = await Promise.all([
        page.locator('#workspace-events [data-workspace-event]').count(),
        page.locator('#workspace-events .skeleton').count(),
        page.locator('#workspace-people .skeleton').count(),
      ]);
      return eventRows > 0 && eventSkeletons === 0 && peopleSkeletons === 0;
    }, label, Math.max(1, timeoutMs - (Date.now() - started)));
  } finally {
    result.readinessDurationMs = Date.now() - started;
    const counts = await Promise.allSettled([
      page.locator('#workspace-events [data-workspace-event]').count(),
      page.locator('#workspace-people ul > li').count(),
    ]);
    result.eventRows = counts[0].status === 'fulfilled' ? counts[0].value : null;
    result.personRows = counts[1].status === 'fulfilled' ? counts[1].value : null;
  }
}

function preserveReviewEvidence() {
  const filenames = ['browser-review-screenshots.json', 'review-desktop-1280.png',
    'review-mobile-events-390.png', 'review-mobile-people-390.png'];
  const existing = filenames.filter(filename => fs.existsSync(path.join(OUTPUT, filename)));
  if (!existing.length) return null;
  const relative = `review-history/${new Date().toISOString().replace(/[:.]/g, '-')}`;
  const destination = path.join(OUTPUT, relative);
  fs.mkdirSync(destination, { recursive: true });
  for (const filename of existing) fs.copyFileSync(path.join(OUTPUT, filename), path.join(destination, filename));
  return { directory: relative, files: existing };
}

async function measureReviewGeometry(page, scene) {
  await page.evaluate(() => document.fonts.ready);
  return page.evaluate(currentScene => {
    const box = element => {
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      return { x: rect.x, y: rect.y, top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right,
        width: rect.width, height: rect.height };
    };
    const shown = element => !!element && element.getClientRects().length > 0 &&
      getComputedStyle(element).visibility !== 'hidden' && element.getBoundingClientRect().width > 0;
    const name = element => {
      const copy = element.cloneNode(true);
      copy.querySelectorAll('[aria-hidden="true"]').forEach(hidden => hidden.remove());
      return (element.getAttribute('aria-label') || copy.textContent || '').replace(/\s+/g, ' ').trim();
    };
    const nav = [...document.querySelectorAll('nav')].find(element => {
      const rect = element.getBoundingClientRect();
      return shown(element) && getComputedStyle(element).position === 'fixed' && Math.abs(rect.bottom - innerHeight) < 2;
    });
    const bottomNav = box(nav);
    const usableBottom = bottomNav?.top ?? innerHeight;
    const stickySpans = [...document.querySelectorAll('header,nav,div')].filter(element => {
      const position = getComputedStyle(element).position;
      const rect = element.getBoundingClientRect();
      return shown(element) && ['fixed', 'sticky'].includes(position) && rect.width >= innerWidth * 0.9 &&
        rect.top >= -1 && rect.top < innerHeight / 2;
    }).map(box).sort((a, b) => a.top - b.top);
    let usableTop = 0;
    for (const span of stickySpans) if (span.top <= usableTop + 1) usableTop = Math.max(usableTop, span.bottom);
    function hit(element, x, y) {
      if (x < 0 || x >= innerWidth || y < usableTop || y >= usableBottom) return { checked: false, reason: 'outside usable viewport' };
      const found = document.elementFromPoint(x, y);
      return { checked: true, hitsTarget: !!found && (found === element || element.contains(found)),
        hitTag: found?.tagName ?? null };
    }
    const title = [...document.querySelectorAll('#workspace-events [data-workspace-event] h3 a')].find(shown);
    const titleRect = box(title);
    const titleCenter = titleRect ? hit(title, titleRect.x + titleRect.width / 2, titleRect.y + titleRect.height / 2) : null;
    const allowed = new Set(['Set it up', 'Not now', 'Browse events', 'Your people', 'My card', 'Scan', 'Add person',
      'Full People view', 'View person', 'Capture a person', 'Recent', 'Follow-ups', 'Met again', 'Filters',
      'Clear selection', 'People here', 'Selected event', 'Scan here']);
    const targets = [...document.querySelectorAll('a,button')].filter(element => shown(element) && allowed.has(name(element))).map(element => {
      const rect = box(element);
      const x = rect.x + rect.width / 2;
      const y = rect.y + rect.height / 2;
      const scope = element.closest('#workspace-people') ? 'people' : element.closest('.workspace-anchors') ? 'anchors'
        : element.closest('[data-workspace-event]') ? 'event' : ['Set it up', 'Not now'].includes(name(element)) ? 'setup' : 'global';
      const after = getComputedStyle(element, '::after');
      const expandedAtLeast44 = !['none', 'normal'].includes(after.content) &&
        Number.parseFloat(after.width) >= 44 && Number.parseFloat(after.height) >= 44;
      const band = [[x, y - 21.5], [x, y + 21.5], [x - 21.5, y], [x + 21.5, y]].map(([px, py]) => hit(element, px, py));
      const fullyInUsableViewport = rect.top >= usableTop && rect.bottom <= usableBottom && rect.left >= 0 && rect.right <= innerWidth;
      return { label: name(element), scope, rect, fullyInUsableViewport, center: hit(element, x, y),
        paintedAtLeast44: rect.width >= 44 && rect.height >= 44,
        targetAtLeast44: rect.width >= 44 && rect.height >= 44 || expandedAtLeast44 && band.every(point => point.checked && point.hitsTarget),
        probesAt44Band: band, after: { content: after.content, width: after.width, height: after.height } };
    });
    const setupLink = [...document.querySelectorAll('#workspace-events a[href="/onboarding"]')].find(element => name(element) === 'Set it up');
    const caption = document.querySelector('.workspace-anchors > span');
    return { scene: currentScene, viewport: { width: innerWidth, height: innerHeight }, scrollY,
      scrollWidth: document.documentElement.scrollWidth, usableTop, usableBottom, bottomNav,
      heading: box(document.querySelector('.workspace-heading')), headingTitle: box(document.querySelector('.workspace-heading h1')),
      anchorContextCaptionVisible: shown(caption), setupBanner: box(setupLink?.closest('.border-l-2')),
      firstEventTitle: title ? { text: title.textContent.trim(), rect: titleRect, center: titleCenter,
        fullyWithinUsableViewport: titleRect.top >= usableTop && titleRect.bottom <= usableBottom && titleCenter.hitsTarget === true,
        bottomClearance: usableBottom - titleRect.bottom } : null,
      targets, tapTargetShortfalls: targets.filter(target => target.fullyInUsableViewport && !target.targetAtLeast44)
        .map(({ label, scope, rect }) => ({ label, scope, rect })) };
  }, scene);
}

async function diagnoseReload(baseURL, uri, reviewOnly = false) {
  const { chromium, request } = require('playwright');
  const { MongoClient } = require('mongodb');
  const reviewEmail = 'local-review@pulseblr.test';
  const reviewId = `devlogin:${reviewEmail}`;
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 15_000 });
  await client.connect();
  const db = client.db(DATABASE);
  if (!await db.collection('users').findOne({ googleId: reviewId, email: reviewEmail })) {
    await client.close();
    throw new Error('Retained Local Review actor must already exist');
  }
  const hash = value => createHash('sha256').update(value).digest('hex');
  const snapshot = async () => {
    const state = {};
    for (const name of ['contacts', 'folders', 'people', 'interactions', 'trackerentries']) {
      state[name] = await db.collection(name).find({ userId: reviewId }).sort({ _id: 1 }).toArray();
    }
    state.card = (await db.collection('users').findOne({ googleId: reviewId }, { projection: { card: 1 } }))?.card;
    return hash(JSON.stringify(state));
  };
  const before = await snapshot();
  const report = { startedAt: new Date().toISOString(), baseURL, database: DATABASE, account: reviewEmail,
    mode: reviewOnly ? 'read-only-approval-screenshots' : 'read-only-reload-diagnostic', guard: 'Existing isolated database/server canary passed',
    mutations: 'Auth.js dev-login only; no contact/folder/person/tracker/card writes or cleanup',
    loads: [], exceptions: [], failedToParse: [], scriptResponses: [], scriptNetwork: [], consoleErrors: [], screenshots: [], warmup: [] };
  if (reviewOnly) report.previousEvidence = preserveReviewEvidence();
  let phase = 'initial';
  let browser;
  let warmClient;
  let warmCookies = [];
  const pending = new Set();
  const track = promise => { pending.add(promise); promise.finally(() => pending.delete(promise)).catch(() => {}); };
  const nextDirectories = fs.readdirSync(ROOT, { withFileTypes: true }).filter(entry => entry.isDirectory() && entry.name.startsWith('.next')).map(entry => entry.name);
  function diskDigests(url) {
    const pathname = new URL(url).pathname;
    if (!pathname.startsWith('/_next/')) return [];
    const relative = decodeURIComponent(pathname.slice('/_next/'.length));
    if (relative.split(/[\\/]/).includes('..')) return [];
    const matches = [];
    for (const directory of nextDirectories) for (const prefix of ['', 'dev']) {
      const filename = path.join(ROOT, directory, prefix, relative);
      if (fs.existsSync(filename) && fs.statSync(filename).isFile()) {
        const data = fs.readFileSync(filename);
        matches.push({ path: path.relative(ROOT, filename).replace(/\\/g, '/'), bytes: data.length, sha256: hash(data) });
      }
    }
    return matches;
  }
  try {
    warmClient = await request.newContext({ timeout: 90_000 });
    await warmReadRoutes(warmClient, baseURL, ['/api/auth/session', '/api/auth/csrf', ...READ_ONLY_PAGE_SHELLS, '/?q=React',
      '/api/events?techOnly=true&q=React', '/api/events/facets?techOnly=true&q=React'], report.warmup, 'anonymous');
    await localSession(warmClient, baseURL, reviewEmail);
    await warmReadRoutes(warmClient, baseURL, ['/api/people?sort=recent', '/api/people/facets?sort=recent', '/api/folders', '/api/me/preferences'],
      report.warmup, 'retained-local-review');
    warmCookies = (await warmClient.storageState()).cookies;
    await warmClient.dispose();
    warmClient = null;
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
    await context.addCookies(warmCookies);
    warmCookies = [];
    const page = await context.newPage();
    page.setDefaultTimeout(20_000);
    page.setDefaultNavigationTimeout(60_000);
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Debugger.enable');
    cdp.on('Runtime.exceptionThrown', ({ exceptionDetails: detail }) => report.exceptions.push({ phase,
      at: new Date().toISOString(), url: detail.url, line: detail.lineNumber, column: detail.columnNumber,
      description: safeError(detail.exception?.description || detail.text),
      frames: detail.stackTrace?.callFrames?.map(({ functionName, url, lineNumber, columnNumber }) => ({ functionName, url, lineNumber, columnNumber })) }));
    cdp.on('Debugger.scriptFailedToParse', event => {
      const failure = { phase, url: event.url, startLine: event.startLine, startColumn: event.startColumn,
        endLine: event.endLine, endColumn: event.endColumn, engineHash: event.hash };
      report.failedToParse.push(failure);
      track(cdp.send('Debugger.getScriptSource', { scriptId: event.scriptId }).then(({ scriptSource }) => {
        failure.bytes = Buffer.byteLength(scriptSource);
        failure.sha256 = hash(scriptSource);
        failure.prefix = scriptSource.slice(0, 200);
        failure.suffix = scriptSource.slice(-200);
      }).catch(error => { failure.sourceError = safeError(error); }));
    });
    cdp.on('Network.responseReceived', ({ type, response }) => {
      if (type === 'Script') report.scriptNetwork.push({ phase, url: response.url, status: response.status,
        fromDiskCache: !!response.fromDiskCache, fromServiceWorker: !!response.fromServiceWorker,
        mimeType: response.mimeType, encodedDataLength: response.encodedDataLength });
    });
    page.on('pageerror', error => report.exceptions.push({ phase, source: 'playwright-pageerror',
      at: new Date().toISOString(), description: safeError(error.stack || error) }));
    page.on('console', message => { if (message.type() === 'error') report.consoleErrors.push({ phase,
      text: safeError(message.text()), location: message.location() }); });
    page.on('response', response => {
      if (response.request().resourceType() !== 'script' || new URL(response.url()).origin !== new URL(baseURL).origin) return;
      const currentPhase = phase;
      track(response.body().then(body => report.scriptResponses.push({ phase: currentPhase, url: response.url(), status: response.status(),
        contentType: response.headers()['content-type'], declaredContentLength: response.headers()['content-length'] || null,
        bodyBytes: body.length, sha256: hash(body), disk: diskDigests(response.url()) })).catch(error =>
        report.scriptResponses.push({ phase: currentPhase, url: response.url(), bodyError: safeError(error) })));
    });
    const target = `${baseURL}/?q=React&people.eventId=${EVENTS[0].id}#workspace-people`;
    for (let iteration = 0; iteration < (reviewOnly ? 1 : 4); iteration++) {
      phase = iteration === 0 ? 'initial' : `hard-reload-${iteration}`;
      const current = { phase };
      report.loads.push(current);
      try {
        const response = iteration === 0 ? await page.goto(target, { waitUntil: 'domcontentloaded' })
          : await page.reload({ waitUntil: 'domcontentloaded' });
        current.status = response?.status();
        await waitForReviewWorkspace(page, current, 'Read-only Events and People settle');
        current.hydrated = true;
        await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }));
        const filename = iteration === 0 ? 'review-desktop-1280.png' : `reload-diagnostic-${iteration}.png`;
        await page.screenshot({ path: path.join(OUTPUT, filename), fullPage: false, animations: 'disabled' });
        report.screenshots.push(filename);
      } catch (error) {
        current.hydrated = false;
        current.error = safeError(error);
        const filename = `reload-diagnostic-failure-${iteration}.png`;
        await page.screenshot({ path: path.join(OUTPUT, filename), fullPage: false }).catch(() => {});
        report.screenshots.push(filename);
      }
      console.log(`${current.hydrated ? 'PASS' : 'FAIL'} read-only ${phase}`);
    }
    if (reviewOnly) {
      phase = 'mobile-approval';
      const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
        serviceWorkers: 'block' });
      await mobile.addCookies(await context.cookies());
      const phone = await mobile.newPage();
      phone.on('pageerror', error => report.exceptions.push({ phase, description: safeError(error.stack || error) }));
      phone.on('console', message => { if (message.type() === 'error') report.consoleErrors.push({ phase,
        text: safeError(message.text()), location: message.location() }); });
      const mobileLoad = { phase, hydrated: false };
      report.loads.push(mobileLoad);
      const response = await phone.goto(target, { waitUntil: 'domcontentloaded' });
      mobileLoad.status = response?.status();
      await waitForReviewWorkspace(phone, mobileLoad, 'Approval Events and People settle on mobile');
      const rows = mobileLoad.personRows;
      assert(rows > 0, 'Retained Local Review must display its real seeded Preview rows');
      await phone.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }));
      report.geometry = [await measureReviewGeometry(phone, 'mobile-events-top')];
      await phone.screenshot({ path: path.join(OUTPUT, 'review-mobile-events-390.png'), fullPage: false, animations: 'disabled' });
      report.screenshots.push('review-mobile-events-390.png');
      await phone.getByRole('navigation', { name: 'Explore sections' }).getByRole('link', { name: 'Your people', exact: true }).click();
      let lastScroll = null;
      let stableScrollSamples = 0;
      await until(async () => {
        const position = await phone.evaluate(() => window.scrollY);
        stableScrollSamples = lastScroll !== null && Math.abs(position - lastScroll) < 0.5 ? stableScrollSamples + 1 : 0;
        lastScroll = position;
        return stableScrollSamples >= 3;
      }, 'People anchor scroll settles');
      mobileLoad.peopleAnchorReadiness = {};
      await waitForReviewWorkspace(phone, mobileLoad.peopleAnchorReadiness, 'Events and People settle at the People anchor');
      report.geometry.push(await measureReviewGeometry(phone, 'mobile-people-anchor'));
      await phone.screenshot({ path: path.join(OUTPUT, 'review-mobile-people-390.png'), fullPage: false, animations: 'disabled' });
      report.screenshots.push('review-mobile-people-390.png');
      const dimensions = await phone.evaluate(() => ({ viewport: innerWidth, scrollWidth: document.documentElement.scrollWidth,
        eventsMounted: !!document.getElementById('workspace-events'), peopleMounted: !!document.getElementById('workspace-people') }));
      assert(dimensions.scrollWidth <= dimensions.viewport + 1 && dimensions.eventsMounted && dimensions.peopleMounted);
      Object.assign(mobileLoad, { hydrated: true, ...dimensions });
      report.visualChecks = [
        { name: 'First mobile event title is fully visible above bottom navigation',
          passed: report.geometry[0].firstEventTitle?.fullyWithinUsableViewport === true },
        { name: 'Visible measured actions have a 44px target',
          passed: report.geometry.every(scene => scene.tapTargetShortfalls.length === 0) },
        { name: 'Visible measured action centers are not covered',
          passed: report.geometry.every(scene => scene.targets.filter(target => target.fullyInUsableViewport)
            .every(target => target.center.checked && target.center.hitsTarget)) },
      ];
      await mobile.close();
    }
    await Promise.allSettled([...pending]);
    await context.close();
  } catch (error) { report.fatal = safeError(error); }
  finally {
    if (browser) await browser.close().catch(() => {});
    if (warmClient) await warmClient.dispose().catch(() => {});
    report.relationshipsAndCardUnchanged = before === await snapshot();
    report.finishedAt = new Date().toISOString();
    await client.close();
    report.passed = !report.fatal && report.exceptions.length === 0 && report.consoleErrors.length === 0 &&
      report.loads.every(load => load.hydrated) && report.relationshipsAndCardUnchanged &&
      (!report.visualChecks || report.visualChecks.every(check => check.passed));
    fs.mkdirSync(OUTPUT, { recursive: true });
    const reportName = reviewOnly ? 'browser-review-screenshots.json' : 'browser-reload-diagnostic.json';
    fs.writeFileSync(path.join(OUTPUT, reportName), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ passed: report.passed, loads: report.loads, exceptions: report.exceptions, failedToParse: report.failedToParse,
      relationshipsAndCardUnchanged: report.relationshipsAndCardUnchanged, report: `docs/verification/combined-workspace/${reportName}` }, null, 2));
    if (!report.passed) process.exitCode = 1;
  }
}

async function main() {
  if (!process.argv.includes('--run')) {
    console.log(JSON.stringify({ mode: 'plan-only', browserLaunched: false, databaseConnected: false,
      run: 'node scripts/diag-combined-browser.js --run', readOnlyReloadDiagnostic: 'node scripts/diag-combined-browser.js --run --diagnose-reload',
      readOnlyApprovalScreenshots: 'node scripts/diag-combined-browser.js --run --review-screenshots', database: DATABASE,
      account: EMAIL, screenshotsAndReport: 'docs/verification/combined-workspace/',
      cases: CASES, faults: ['One bounded offline People request and retry', 'One delayed real event response; payload unchanged'],
      exclusions: ['No physical camera', 'No Google OAuth', 'No production service-worker claim', 'No mock API payloads'],
      cleanup: 'Exact dedicated account and its owned rows in finally; imported Events and Local Review are never written' }, null, 2));
    return;
  }

  loadEnv();
  const baseURL = process.env.PULSEBLR_BASE_URL || 'http://localhost:3207';
  const origin = new URL(baseURL);
  assert(origin.protocol === 'http:' && origin.hostname === 'localhost' && origin.pathname === '/' &&
    !origin.username && !origin.password && !origin.search && !origin.hash, 'Only an HTTP localhost origin is allowed');
  const uri = process.env.MONGODB_URI;
  assert(uri, 'An explicit isolated MONGODB_URI is required');
  assert.equal(decodeURIComponent(new URL(uri).pathname.slice(1)), DATABASE, 'Refusing any other database');

  await verifyServer(baseURL);
  if (process.argv.includes('--diagnose-reload')) return diagnoseReload(baseURL, uri);
  if (process.argv.includes('--review-screenshots')) return diagnoseReload(baseURL, uri, true);
  const { MongoClient, ObjectId } = require('mongodb');
  const { chromium, request } = require('playwright');
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 15_000 });
  await client.connect();
  const db = client.db(DATABASE);
  const ownedCollections = ['contacts', 'folders', 'people', 'interactions', 'trackerentries'];
  const report = { startedAt: new Date().toISOString(), baseURL, database: DATABASE, account: EMAIL,
    guard: 'diag-hobnob-people.ts --verify-server-only passed before sign-in or fixture mutations',
    cases: [], screenshots: [], layout: [], requests: [], warmup: [], consoleErrors: [], networkFailures: [], badResponses: [],
    imageFailures: [], deliberateFaults: [], parseDiagnostics: [], documentLoads: [],
    exclusions: ['Physical camera/QR decoding', 'Google OAuth', 'Production service worker'],
    browserLaunched: false, cleanup: null, importedEventsUnchanged: false, passed: false };
  let browser;
  let page;
  let warmClient;
  let warmCookies = [];
  let phase = 'preflight';
  let deliberateFault = null;
  let beforeEvents;
  let cleanupAllowed = false;
  let runTimer;
  const diagnosticReads = new Set();

  async function instrumentParsing(current) {
    const cdp = await current.context().newCDPSession(current);
    await cdp.send('Runtime.enable');
    await cdp.send('Debugger.enable');
    cdp.on('Runtime.exceptionThrown', ({ exceptionDetails: detail }) => report.parseDiagnostics.push({
      kind: 'runtime-exception', phase, at: new Date().toISOString(), url: detail.url,
      line: detail.lineNumber, column: detail.columnNumber,
      description: safeError(detail.exception?.description || detail.text), frames: detail.stackTrace?.callFrames,
    }));
    cdp.on('Debugger.scriptFailedToParse', failure => {
      const detail = { kind: 'failed-to-parse', phase, url: failure.url, line: failure.startLine,
        column: failure.startColumn, endLine: failure.endLine, engineHash: failure.hash };
      report.parseDiagnostics.push(detail);
      const read = cdp.send('Debugger.getScriptSource', { scriptId: failure.scriptId }).then(({ scriptSource }) => {
        detail.bytes = Buffer.byteLength(scriptSource);
        detail.sha256 = createHash('sha256').update(scriptSource).digest('hex');
        detail.prefix = scriptSource.slice(0, 200);
        detail.suffix = scriptSource.slice(-200);
      }).catch(error => { detail.sourceError = safeError(error); });
      diagnosticReads.add(read);
      read.finally(() => diagnosticReads.delete(read)).catch(() => {});
    });
    current.on('response', response => {
      if (response.request().resourceType() !== 'document' || new URL(response.url()).origin !== origin.origin) return;
      const detail = { phase, path: new URL(response.url()).pathname + new URL(response.url()).search, status: response.status() };
      report.documentLoads.push(detail);
      const read = response.body().then(body => {
        detail.bytes = body.length;
        detail.sha256 = createHash('sha256').update(body).digest('hex');
        detail.suffix = body.toString('utf8').slice(-200);
      }).catch(error => { detail.bodyError = safeError(error); });
      diagnosticReads.add(read);
      read.finally(() => diagnosticReads.delete(read)).catch(() => {});
    });
  }

  const eventSnapshot = async () => createHash('sha256').update(JSON.stringify(await db.collection('events')
    .find({ _id: { $in: EVENTS.map(event => new ObjectId(event.id)) } }).sort({ _id: 1 }).toArray())).digest('hex');
  const ownedCounts = async () => Object.fromEntries(await Promise.all(ownedCollections.map(async name =>
    [name, await db.collection(name).countDocuments({ userId: USER_ID })])));
  async function cleanup() {
    assert.equal(USER_ID, 'devlogin:workspace-browser-qa@pulseblr.test');
    const user = await db.collection('users').findOne({ googleId: USER_ID });
    assert(!user || user.email === EMAIL, 'Dedicated account identity differs; refusing cleanup');
    for (const name of ownedCollections) await db.collection(name).deleteMany({ userId: USER_ID });
    await db.collection('users').deleteMany({ googleId: USER_ID, email: EMAIL });
    const counts = await ownedCounts();
    const users = await db.collection('users').countDocuments({ googleId: USER_ID, email: EMAIL });
    assert(Object.values(counts).every(count => count === 0) && users === 0, 'Dedicated-account cleanup left rows');
    return { scope: USER_ID, counts, users, passed: true };
  }
  const event = key => EVENTS.find(item => item.key === key);
  const peoplePanel = () => page.locator('#workspace-people');
  const eventRow = key => page.locator(`[data-workspace-event="${event(key).id}"]`).first();
  const params = () => new URL(page.url()).searchParams;
  async function visible(locator) { await locator.waitFor({ state: 'visible', timeout: 30_000 }); }
  async function screenshot(name, fullPage = true) {
    const filename = `${name}.png`;
    if (fullPage) {
      if (await page.locator('#workspace-people').count()) {
        await until(async () => await page.locator('#workspace-people .skeleton').count() === 0,
          'People settles before full-page capture');
      }
      await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }));
      await until(async () => await page.evaluate(() => window.scrollY) === 0, 'full-page capture starts at scroll top');
    }
    await page.screenshot({ path: path.join(OUTPUT, filename), fullPage, animations: 'disabled' });
    report.screenshots.push(filename);
    report.capturePositions = report.capturePositions || [];
    report.capturePositions.push({ filename, fullPage, scrollY: await page.evaluate(() => window.scrollY) });
  }
  async function workspaceReady(authenticated = true) {
    await visible(page.locator('#workspace-events'));
    await visible(peoplePanel());
    await visible(peoplePanel().getByRole('heading', { name: authenticated ? "People you've met" : 'Your people, kept private' }));
    if (authenticated) await visible(peoplePanel().getByRole('textbox', { name: 'Search people' }));
  }
  async function go(key, extra = {}) {
    const query = new URLSearchParams({ q: event(key).query, ...extra });
    const response = await page.goto(`${baseURL}/?${query}`, { waitUntil: 'domcontentloaded' });
    assert(response?.ok(), 'Workspace navigation must return 2xx');
    await workspaceReady();
    await visible(eventRow(key));
  }
  async function select(key) {
    await visible(eventRow(key));
    await eventRow(key).getByRole('button', { name: /^(People here|Selected event)$/ }).click();
    await until(() => params().get('people.eventId') === event(key).id, 'selected event URL');
    await visible(peoplePanel().getByText(`At ${event(key).title}`, { exact: true }));
  }
  async function layout(label, mobile) {
    const measurements = await page.evaluate(() => {
      const events = document.getElementById('workspace-events');
      const people = document.getElementById('workspace-people');
      const rect = element => { const r = element.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom }; };
      return { viewport: innerWidth, scrollWidth: document.documentElement.scrollWidth, bodyScrollWidth: document.body.scrollWidth,
        events: rect(events), people: rect(people), eventsMounted: !!events, peopleMounted: !!people };
    });
    report.layout.push({ label, ...measurements });
    assert(measurements.scrollWidth <= measurements.viewport + 1 && measurements.bodyScrollWidth <= measurements.viewport + 1,
      `${label}: horizontal body overflow`);
    assert(measurements.events.width > 0 && measurements.people.width > 0, 'Both sections have rendered geometry');
    if (mobile) assert(measurements.people.y >= measurements.events.bottom - 1, 'Mobile sections must stack');
    else assert(measurements.people.x >= measurements.events.right - 1, 'Desktop sections must sit side by side');
  }
  async function runCase(name, fn) {
    phase = name;
    const started = Date.now();
    try { await fn(); report.cases.push({ name, passed: true, durationMs: Date.now() - started }); }
    catch (error) {
      report.cases.push({ name, passed: false, durationMs: Date.now() - started, error: safeError(error) });
      if (page && !page.isClosed()) await screenshot(`failure-${report.cases.length}`, false).catch(() => {});
    }
    const result = report.cases.at(-1);
    console.log(`${result.passed ? 'PASS' : 'FAIL'} ${name}${result.error ? `: ${result.error}` : ''}`);
  }
  function watch(context, actor) {
    context.on('request', request => {
      const url = new URL(request.url());
      if (url.origin === origin.origin && url.pathname.startsWith('/api/')) {
        report.requests.push({ actor, phase, method: request.method(), path: url.pathname + url.search });
      }
    });
    context.on('requestfailed', request => {
      const url = new URL(request.url());
      const error = request.failure()?.errorText || 'unknown network failure';
      report.networkFailures.push({ actor, phase, path: url.origin === origin.origin ? url.pathname + url.search : url.origin + url.pathname,
        kind: request.resourceType(), error, classification: deliberateFault === 'intentional-offline-transport' && /ERR_INTERNET_DISCONNECTED/.test(error)
          ? deliberateFault : /ERR_ABORTED/.test(error) ? 'navigation-or-stale-request-abort' : 'unexpected' });
    });
    context.on('response', response => {
      if (response.status() < 400) return;
      const url = new URL(response.url());
      report.badResponses.push({ actor, phase, status: response.status(), kind: response.request().resourceType(),
        path: url.origin === origin.origin ? url.pathname + url.search : url.origin + url.pathname, classification: 'unexpected' });
    });
    context.on('page', current => {
      current.on('console', message => {
        if (message.type() !== 'error') return;
        const content = message.text();
        const offlineFailure = deliberateFault === 'intentional-offline-transport' &&
          /ERR_INTERNET_DISCONNECTED|ClientFetchError: Failed to fetch/.test(content);
        report.consoleErrors.push({ actor, phase, at: new Date().toISOString(), text: safeError(content),
          location: message.location(), classification: offlineFailure ? deliberateFault : 'unexpected' });
      });
      current.on('pageerror', error => report.consoleErrors.push({ actor, phase, at: new Date().toISOString(),
        text: safeError(error.stack || error), classification: 'uncaught-page-error' }));
    });
  }

  try {
    const imported = await db.collection('events').find({ _id: { $in: EVENTS.map(item => new ObjectId(item.id)) },
      createdByUserId: { $exists: false }, source: { $ne: 'manual' }, isTechEvent: true,
      deletedAt: null, $or: [{ visibility: { $exists: false } }, { visibility: 'public' }] }).toArray();
    assert.equal(imported.length, EVENTS.length, 'All three real public imported events are required');
    for (const item of EVENTS) item.title = imported.find(row => String(row._id) === item.id).title;
    report.events = EVENTS.map(({ key, id, title }) => ({ key, id, title }));
    beforeEvents = await eventSnapshot();
    cleanupAllowed = true;
    report.priorSyntheticCleanup = await cleanup();
    fs.mkdirSync(OUTPUT, { recursive: true });
    warmClient = await request.newContext({ timeout: 90_000 });
    await warmReadRoutes(warmClient, baseURL, ['/api/auth/session', '/api/auth/csrf', ...READ_ONLY_PAGE_SHELLS, '/?q=React',
      '/api/events?techOnly=true&q=React', '/api/events/facets?techOnly=true&q=React', `/api/events/${event('react').id}`],
    report.warmup, 'anonymous');
    await localSession(warmClient, baseURL, EMAIL);
    await warmReadRoutes(warmClient, baseURL, ['/api/people?sort=recent', '/api/people/facets?sort=recent', '/api/folders',
      '/api/contacts', '/api/contacts/tags', '/api/me/preferences', '/api/tracker', '/api/phase6/follow-ups', '/api/me/card',
      `/api/folders/for-event?eventId=${event('react').id}`], report.warmup, 'dedicated-synthetic-user');
    // The API cookie jar transfers in memory; no storage-state path is ever written.
    warmCookies = (await warmClient.storageState()).cookies;
    await warmClient.dispose();
    warmClient = null;
    browser = await chromium.launch({ headless: true });
    report.browserLaunched = true;
    runTimer = setTimeout(() => void browser.close(), 8 * 60_000);

    const anonymous = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
    watch(anonymous, 'anonymous');
    page = await anonymous.newPage();
    await instrumentParsing(page);
    page.setDefaultTimeout(20_000);
    page.setDefaultNavigationTimeout(60_000);
    await runCase(CASES[0], async () => {
      const response = await page.goto(`${baseURL}/?q=React`, { waitUntil: 'domcontentloaded' });
      assert(response?.ok(), 'Anonymous workspace returns 2xx');
      await workspaceReady(false);
      await visible(eventRow('react'));
      await layout('anonymous-desktop-1280', false);
      await screenshot('anonymous-desktop-1280');
      const privateRequests = report.requests.filter(request => request.actor === 'anonymous' &&
        /^\/api\/(?:people|contacts|folders|me\/card|phase6|tracker)(?:\/|\?|$)/.test(request.path));
      assert.equal(privateRequests.length, 0, 'Anonymous rendering must make zero private API calls');
      await page.goto(`${baseURL}/?q=Agentic&people.eventId=${event('react').id}`, { waitUntil: 'domcontentloaded' });
      await workspaceReady(false);
      await visible(eventRow('agentic'));
      await eventRow('agentic').getByRole('button', { name: 'Scan here', exact: true }).click();
      await page.waitForURL(url => url.pathname === '/login');
      const callback = new URL(params().get('callbackUrl'), baseURL);
      assert.equal(callback.origin, origin.origin);
      assert.equal(callback.pathname, '/');
      assert.equal(callback.searchParams.get('q'), 'Agentic');
      assert.equal(callback.searchParams.get('people.eventId'), event('agentic').id,
        'Anonymous Scan here preserves the clicked event rather than the previously selected context');
      assert.equal(report.requests.filter(request => request.actor === 'anonymous' &&
        /^\/api\/(?:people|contacts|folders|me\/card|phase6|tracker)(?:\/|\?|$)/.test(request.path)).length, 0);
    });
    await anonymous.close();

    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
    watch(context, 'dedicated-synthetic-user');
    await context.addCookies(warmCookies);
    warmCookies = [];
    const browserSession = await (await context.request.get(`${baseURL}/api/auth/session`)).json();
    assert.equal(browserSession.user?.id, USER_ID, 'Browser must inherit only the dedicated synthetic session');
    page = await context.newPage();
    await instrumentParsing(page);
    page.setDefaultTimeout(20_000);
    page.setDefaultNavigationTimeout(60_000);

    await runCase(CASES[1], async () => {
      await go('react', { 'people.q': 'Workspace', 'people.sort': 'name' });
      assert.equal(await db.collection('folders').countDocuments({ userId: USER_ID }), 0);
      await select('react');
      const details = eventRow('react').locator('details');
      await details.locator('summary').click();
      assert(await details.getAttribute('open') !== null, 'Inline event details open');
      assert.equal(params().get('q'), 'React');
      assert.equal(params().get('people.q'), 'Workspace');
      assert.equal(params().get('people.sort'), 'name');
      await peoplePanel().getByRole('textbox', { name: 'Search people' }).fill('Workspace QA');
      await until(() => params().get('people.q') === 'Workspace QA', 'People search debounce');
      await peoplePanel().getByRole('button', { name: 'Clear selection', exact: true }).click();
      await visible(peoplePanel().getByText('Across all your events', { exact: true }));
      await peoplePanel().getByRole('textbox', { name: 'Search people' }).fill('Workspace');
      await until(() => params().get('people.q') === 'Workspace', 'People search after clearing');
      assert(!params().has('people.eventId'), 'People writer must not resurrect the cleared event');
      assert.equal(params().get('q'), 'React');
      await page.reload({ waitUntil: 'domcontentloaded' });
      await workspaceReady();
      await visible(peoplePanel().getByText('Across all your events', { exact: true }));
      assert(!params().has('people.eventId'), 'Reload must keep the cleared event absent');
      await select('react');
      assert.equal(await db.collection('folders').countDocuments({ userId: USER_ID }), 0, 'Browsing creates no folder');
      await layout('signed-in-desktop-1280', false);
      await screenshot('signed-in-desktop-1280');
    });

    await runCase(CASES[2], async () => {
      const trigger = peoplePanel().getByRole('button', { name: 'Add person', exact: true });
      await trigger.focus();
      await page.keyboard.press('Enter');
      const dialog = page.getByRole('dialog');
      await visible(dialog.getByText('Create a private folder for this event to keep its people and conversation notes together.', { exact: true }));
      await visible(dialog.getByRole('button', { name: 'Create event folder and continue', exact: true }));
      const focusable = dialog.locator('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])');
      await focusable.last().focus();
      await page.keyboard.press('Tab');
      assert(await focusable.first().evaluate(element => element === document.activeElement), 'Tab remains inside the dialog');
      await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
      await dialog.waitFor({ state: 'hidden' });
      assert(await trigger.evaluate(element => element === document.activeElement), 'Cancel restores keyboard focus to Add person');
      assert.equal(await db.collection('folders').countDocuments({ userId: USER_ID }), 0, 'Cancel must make no folder');
    });

    await runCase(CASES[3], async () => {
      await peoplePanel().getByRole('button', { name: 'Add person', exact: true }).click();
      const confirm = page.getByRole('dialog').getByRole('button', { name: 'Create event folder and continue', exact: true });
      await visible(confirm);
      await confirm.click();
      await page.waitForURL(url => url.pathname === '/scan');
      assert.equal(params().get('mode'), 'type');
      const folder = await db.collection('folders').findOne({ userId: USER_ID, eventId: event('react').id });
      // Native MongoDB does not cast an ObjectId filter. Read only this account's rows to compare.
      const folders = await db.collection('folders').find({ userId: USER_ID }).toArray();
      const prepared = folder || folders.find(row => String(row.eventId) === event('react').id);
      assert(prepared && params().get('folderId') === String(prepared._id), 'Scanner receives the explicitly prepared event folder');
      assert.equal(folders.length, 1, 'Exactly one folder after explicit confirmation');
      const returnTo = new URL(params().get('returnTo'), baseURL);
      assert.equal(returnTo.pathname, '/');
      assert.equal(returnTo.searchParams.get('people.eventId'), event('react').id);
      assert.equal(returnTo.searchParams.get('q'), 'React');
      assert.equal(returnTo.searchParams.get('people.q'), 'Workspace');
      const dialog = page.getByRole('dialog');
      await visible(dialog.getByRole('heading', { name: 'Who did you meet?', exact: true }));
      await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill(PERSON_NAME);
      await dialog.getByRole('textbox', { name: 'Company', exact: true }).fill('QA Engineering');
      await dialog.getByRole('textbox', { name: /^How you met/ }).fill('Synthetic browser verification capture; no real contact data.');
      await visible(dialog.getByRole('heading', { name: PERSON_NAME, exact: true }));
      await visible(dialog.getByText(`Into ${prepared.name}`, { exact: true }));
      await screenshot('typed-capture-review-desktop', false);
      const savedResponse = page.waitForResponse(response => new URL(response.url()).pathname === '/api/contacts' && response.request().method() === 'POST');
      await dialog.getByRole('button', { name: 'Save & close', exact: true }).click();
      assert((await savedResponse).ok(), 'Real capture endpoint must confirm success');
      await page.waitForURL(url => url.pathname === '/' && url.searchParams.get('people.eventId') === event('react').id);
      await workspaceReady();
      await visible(peoplePanel().getByRole('link').filter({ hasText: PERSON_NAME }).first());
      const contact = await db.collection('contacts').findOne({ userId: USER_ID, name: PERSON_NAME });
      assert(contact && String(contact.folderId) === String(prepared._id) && contact.capturedVia === 'manual');
      const person = await db.collection('people').findOne({ userId: USER_ID, displayName: PERSON_NAME });
      assert(person && String(contact.personId) === String(person._id), 'Saved encounter attaches to the displayed Person');
      assert.equal(await db.collection('contacts').countDocuments({ userId: USER_ID }), 1, 'One reviewed capture creates one contact');
      await screenshot('saved-person-desktop-1280');
    });

    await runCase(CASES[4], async () => {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await workspaceReady();
      await visible(peoplePanel().getByText(`At ${event('react').title}`, { exact: true }));
      await visible(peoplePanel().getByRole('link').filter({ hasText: PERSON_NAME }).first());
      await peoplePanel().getByRole('link', { name: 'My card', exact: true }).click();
      await page.waitForURL(url => url.pathname === '/card');
      const returnTo = new URL(params().get('returnTo'), baseURL);
      assert.equal(returnTo.searchParams.get('q'), 'React');
      assert.equal(returnTo.searchParams.get('people.eventId'), event('react').id);
      await visible(page.getByRole('link', { name: 'Close card', exact: true }));
      await page.getByRole('link', { name: 'Close card', exact: true }).click();
      await workspaceReady();
      assert.equal(params().get('q'), 'React');
      assert.equal(params().get('people.q'), 'Workspace');
      assert.equal(params().get('people.eventId'), event('react').id);
      assert.equal(new URL(page.url()).hash, '#workspace-people');
      await visible(peoplePanel().getByRole('link').filter({ hasText: PERSON_NAME }).first());
    });

    await runCase(CASES[5], async () => {
      const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true,
        reducedMotion: 'reduce', serviceWorkers: 'block' });
      watch(mobile, 'mobile-dedicated-synthetic-user');
      // Cookies stay in memory and are never serialized to a report or storage-state file.
      await mobile.addCookies(await context.cookies());
      const desktopPage = page;
      page = await mobile.newPage();
      await instrumentParsing(page);
      page.setDefaultTimeout(20_000);
      page.setDefaultNavigationTimeout(60_000);
      try {
        await go('okta', { 'people.q': 'Workspace' });
        const before = await db.collection('folders').countDocuments({ userId: USER_ID });
        await select('okta');
        await layout('mobile-390', true);
        await page.getByRole('navigation', { name: 'Explore sections' }).getByRole('link', { name: 'Your people', exact: true }).click();
        assert.equal(new URL(page.url()).hash, '#workspace-people');
        await visible(page.locator('#workspace-events'));
        await visible(peoplePanel());
        const motion = await page.evaluate(() => {
          const style = getComputedStyle(document.querySelector('[data-workspace-event] button'));
          return { media: matchMedia('(prefers-reduced-motion: reduce)').matches,
            animation: style.animationDuration, transition: style.transitionDuration, scroll: getComputedStyle(document.documentElement).scrollBehavior };
        });
        report.reducedMotion = motion;
        const seconds = value => value.split(',').every(item => Number.parseFloat(item) <= 0.001);
        assert(motion.media && seconds(motion.animation) && seconds(motion.transition) && motion.scroll !== 'smooth', 'Reduced motion disables animated transitions and smooth scroll');
        const add = peoplePanel().getByRole('button', { name: 'Add person', exact: true });
        await add.focus();
        await page.keyboard.press('Enter');
        const dialog = page.getByRole('dialog');
        await visible(dialog.getByRole('button', { name: 'Create event folder and continue', exact: true }));
        await screenshot('mobile-confirmation-390', false);
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'hidden' });
        assert(await add.evaluate(element => element === document.activeElement), 'Mobile Escape restores focus');
        assert.equal(await db.collection('folders').countDocuments({ userId: USER_ID }), before, 'Mobile selection and cancelled capture create no folder');
        await screenshot('mobile-people-390', false);
        await page.getByRole('navigation', { name: 'Explore sections' }).getByRole('link', { name: 'Browse events', exact: true }).click();
        await screenshot('mobile-events-390', false);
      } finally { await mobile.close(); page = desktopPage; }
    });

    await runCase(CASES[6], async () => {
      await go('react', { 'people.eventId': event('react').id });
      await visible(peoplePanel().getByRole('link').filter({ hasText: PERSON_NAME }).first());
      deliberateFault = 'intentional-offline-transport';
      report.deliberateFaults.push({ type: deliberateFault, purpose: 'Real People request fails offline; no response body/status is fabricated' });
      await context.setOffline(true);
      try {
        await peoplePanel().getByRole('textbox', { name: 'Search people' }).fill('offline QA');
        await visible(peoplePanel().getByText('Could not load your people. Nothing has been lost — try again in a moment.', { exact: true }));
        await visible(eventRow('react'));
        await eventRow('react').locator('summary').click();
        await screenshot('people-offline-error-desktop', false);
      } finally { await context.setOffline(false); }
      await peoplePanel().getByRole('button', { name: 'Try again', exact: true }).click();
      await until(async () => await peoplePanel().getByRole('button', { name: 'Try again', exact: true }).count() === 0, 'Retry clears People failure');
      await peoplePanel().getByRole('textbox', { name: 'Search people' }).fill('');
      await visible(peoplePanel().getByRole('link').filter({ hasText: PERSON_NAME }).first());
      await visible(eventRow('react'));
      deliberateFault = null;
    });

    await runCase(CASES[7], async () => {
      let release;
      let fetched;
      const held = new Promise(resolve => { release = resolve; });
      const upstreamReady = new Promise(resolve => { fetched = resolve; });
      const routePattern = `${baseURL}/api/events/${event('react').id}`;
      let delayed = false;
      const handler = async route => {
        if (delayed) return route.continue();
        delayed = true;
        const response = await route.fetch();
        fetched();
        await held;
        await route.fulfill({ response }).catch(() => {});
      };
      report.deliberateFaults.push({ type: 'held-real-event-response', endpoint: `/api/events/${event('react').id}`,
        purpose: 'Upstream response is real and unchanged; only delivery waits until a newer selection' });
      await context.route(routePattern, handler);
      deliberateFault = 'stale-context-response-test';
      try {
        await page.goto(`${baseURL}/?q=Agentic&people.eventId=${event('react').id}`, { waitUntil: 'domcontentloaded' });
        await Promise.race([upstreamReady, new Promise((_, reject) => setTimeout(() => reject(new Error('Real context request did not reach race barrier')), 30_000))]);
        await visible(eventRow('agentic'));
        await select('agentic');
        release();
        await visible(peoplePanel().getByText(`At ${event('agentic').title}`, { exact: true }));
        await page.waitForTimeout(500);
        assert.equal(params().get('people.eventId'), event('agentic').id);
        assert.equal(params().get('q'), 'Agentic');
        assert.equal(await peoplePanel().getByText(`At ${event('react').title}`, { exact: true }).count(), 0);
        assert.equal(await peoplePanel().getByRole('link').filter({ hasText: PERSON_NAME }).count(), 0, 'React Person must not bleed into Agentic scope');
        await screenshot('stale-context-agentic-desktop-1280');
      } finally { release(); await context.unroute(routePattern, handler); deliberateFault = null; }
    });

    await runCase(CASES[8], async () => {
      const response = await page.goto(`${baseURL}/?q=Okta&people.eventId=invalid`, { waitUntil: 'domcontentloaded' });
      assert(response?.ok());
      await visible(peoplePanel().getByRole('heading', { name: 'Invalid event selection', exact: true }));
      await visible(eventRow('okta'));
      assert.equal(await peoplePanel().getByRole('textbox', { name: 'Search people' }).count(), 0);
      await peoplePanel().getByRole('button', { name: 'Clear selection', exact: true }).click();
      await workspaceReady();
      await visible(peoplePanel().getByText('Across all your events', { exact: true }));
      assert.equal(params().get('q'), 'Okta');
      assert(!params().has('people.eventId'));
      await screenshot('invalid-selection-cleared-desktop-1280');
    });

    phase = 'asset-health';
    report.imageFailures = await page.locator('img').evaluateAll(images => images.filter(image =>
      image.complete && image.naturalWidth === 0 && image.getBoundingClientRect().width > 0).map(image => {
      const url = new URL(image.currentSrc || image.src, location.href);
      return { path: url.origin + url.pathname, alt: image.alt };
    }));
    report.afterCaptureCounts = await ownedCounts();
  } catch (error) { report.fatal = safeError(error); }
  finally {
    clearTimeout(runTimer);
    if (browser) await browser.close().catch(() => {});
    if (warmClient) await warmClient.dispose().catch(() => {});
    await Promise.allSettled([...diagnosticReads]);
    if (beforeEvents) report.importedEventsUnchanged = beforeEvents === await eventSnapshot().catch(() => null);
    if (cleanupAllowed) {
      try { report.cleanup = await cleanup(); }
      catch (error) { report.cleanup = { passed: false, error: safeError(error) }; }
    }
    await client.close();
    report.finishedAt = new Date().toISOString();
    const unexpectedNetwork = report.networkFailures.filter(item => item.classification === 'unexpected');
    const unexpectedResponses = report.badResponses.filter(item => item.classification === 'unexpected');
    const unexpectedConsole = report.consoleErrors.filter(item => item.classification === 'unexpected' || item.classification === 'uncaught-page-error');
    report.passed = !report.fatal && report.cases.length === CASES.length && report.cases.every(item => item.passed) &&
      report.importedEventsUnchanged && report.cleanup?.passed === true && unexpectedNetwork.length === 0 &&
      unexpectedResponses.length === 0 && unexpectedConsole.length === 0 && report.imageFailures.length === 0;
    report.health = { unexpectedNetwork: unexpectedNetwork.length, unexpectedResponses: unexpectedResponses.length,
      unexpectedConsole: unexpectedConsole.length, imageFailures: report.imageFailures.length,
      note: 'External cover/font failures remain material findings. Navigation/stale aborts and the named offline fault remain visible with their classification.' };
    fs.mkdirSync(OUTPUT, { recursive: true });
    fs.writeFileSync(path.join(OUTPUT, 'browser-qa.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ passed: report.passed, cases: report.cases.map(({ name, passed }) => ({ name, passed })),
      health: report.health, cleanup: report.cleanup?.passed, report: 'docs/verification/combined-workspace/browser-qa.json' }, null, 2));
    if (!report.passed) process.exitCode = 1;
  }
}

main().catch(error => { console.error(safeError(error)); process.exitCode = 1; });
