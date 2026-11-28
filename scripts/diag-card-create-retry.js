require('tsx/cjs');
require('./load-env.ts');
const { chromium } = require('playwright');
const mongoose = require('mongoose');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const User = require('../lib/models/User.ts').default;
const Folder = require('../lib/models/Folder.ts').default;
const Contact = require('../lib/models/Contact.ts').default;
const Person = require('../lib/models/Person.ts').default;
const Interaction = require('../lib/models/Interaction.ts').default;

const BASE = 'http://localhost:3207';
const EMAIL = 'hobnob-event-retry@pulseblr.test';
const USER_ID = `devlogin:${EMAIL}`;
const NAME = 'QA response retry event';
const DATE = '2026-11-08';
const BIO = 'QA retry preserves this biography\nQA second event paragraph';
const BASE_BIO = 'QA base first paragraph\nQA base second paragraph';
const PHOTO = 'https://images.example.com/retry-photo.jpg';
const LABEL = 'QA retry public label';
const phase = process.argv[2] || 'check';
if (!/^[a-z0-9-]+$/.test(phase)) throw new Error('Use a simple diagnostic phase label');
const viewportWidth = Number(process.argv[3] || 390);
const output = path.resolve('docs/verification/hobnob-parity');
let stage = 'safety-check';

async function purge() {
  await Promise.all([User.deleteMany({ googleId: USER_ID }), Folder.deleteMany({ userId: USER_ID }),
    Contact.deleteMany({ userId: USER_ID }), Person.deleteMany({ userId: USER_ID }), Interaction.deleteMany({ userId: USER_ID })]);
}

async function main() {
  const uri = process.env.MONGODB_URI;
  if (!uri || !/^pulseblr_hobnob_[a-zA-Z0-9_]+$/.test(new URL(uri).pathname.slice(1))) throw new Error('Refusing a non-isolated database');
  const guard = spawnSync(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/diag-hobnob-people.ts', '--verify-server-only'], { cwd: process.cwd(), stdio: 'pipe' });
  if (guard.status !== 0) throw new Error('Local API/database canary check did not pass');
  await mongoose.connect(uri);
  await purge();
  const browser = await chromium.launch({ headless: true });
  const report = { phase, responseLost: false, postRequests: 0, createdResponses: 0, folderCount: 0,
    previewRestored: false, sameDraft: false, savedDraft: false, preexistingCollisionRefused: false,
    baseBioPersisted: false, textareas: false, vcfEscapedBio: false, horizontalOverflow: 0, consoleErrors: [], expectedNetworkFailures: [] };
  let page;
  try {
    stage = 'local-sign-in';
    const context = await browser.newContext({ viewport: { width: viewportWidth, height: 844 }, hasTouch: viewportWidth < 768 });
    const csrf = await (await context.request.get(`${BASE}/api/auth/csrf`)).json();
    await context.request.post(`${BASE}/api/auth/callback/dev-login`, { form: { email: EMAIL, csrfToken: csrf.csrfToken, callbackUrl: `${BASE}/settings`, json: 'true' } });
    page = await context.newPage();
    page.on('pageerror', error => report.consoleErrors.push(error.message));
    page.on('console', message => { if (message.type() === 'error' && !message.text().includes('Failed to load resource')) report.consoleErrors.push(message.text()); });
    page.on('requestfailed', request => report.expectedNetworkFailures.push({ path: new URL(request.url()).pathname, error: request.failure()?.errorText }));
    stage = 'load-editor';
    await page.goto(`${BASE}/settings#my-card`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.getByRole('button', { name: 'New event', exact: true }).waitFor({ state: 'visible', timeout: 90000 });
    stage = 'save-base-bio';
    const baseBio = page.getByLabel('Bio', { exact: true });
    const baseTextarea = await baseBio.evaluate(element => element.tagName === 'TEXTAREA' && element.maxLength === 200);
    await baseBio.fill(BASE_BIO);
    await page.getByRole('button', { name: 'Save base card', exact: true }).click();
    await page.getByText('Base card saved.', { exact: true }).waitFor({ state: 'visible', timeout: 30000 });
    const baseReadback = await (await context.request.get(`${BASE}/api/me/card`)).json();
    report.baseBioPersisted = baseReadback.card?.headline === BASE_BIO;
    stage = 'fill-new-event';
    await page.getByRole('button', { name: 'New event', exact: true }).click();
    await page.getByLabel('Private event name', { exact: true }).fill(NAME);
    await page.getByLabel('Event date (optional)', { exact: true }).fill(DATE);
    await page.getByLabel('New event bio', { exact: true }).fill(BIO);
    report.textareas = baseTextarea && await page.getByLabel('New event bio', { exact: true }).evaluate(element => element.tagName === 'TEXTAREA' && element.maxLength === 200);
    await page.getByLabel('New event photo URL', { exact: true }).fill(PHOTO);
    await page.getByLabel('New public event label (optional)', { exact: true }).fill(LABEL);
    let loseNextCreated = true;
    let loseNextCollision = false;
    await page.route('**/api/folders', async route => {
      if (route.request().method() !== 'POST') return route.continue();
      report.postRequests++;
      const response = await route.fetch();
      if (response.status() === 201) {
        report.createdResponses++;
        if (loseNextCreated) { loseNextCreated = false; report.responseLost = true; await route.abort('failed'); return; }
      }
      if (response.status() === 409 && loseNextCollision) { loseNextCollision = false; await route.abort('failed'); return; }
      await route.fulfill({ response });
    });
    const create = page.getByRole('button', { name: 'Create event preview', exact: true });
    stage = 'lost-create-and-retry';
    await create.click();
    await page.waitForFunction(() => [...document.querySelectorAll('button')].some(button => button.textContent === 'Create event preview' && !button.disabled), null, { timeout: 30000 });
    await create.evaluate(button => { button.form.requestSubmit(); button.form.requestSubmit(); });
    await page.getByText('Event created. Check the preview, then save privately or publish.', { exact: true }).waitFor({ state: 'visible', timeout: 10000 }).then(() => { report.previewRestored = true; }).catch(() => {});
    report.folderCount = await Folder.countDocuments({ userId: USER_ID, name: NAME });
    if (report.previewRestored) {
      stage = 'save-private-bio';
      report.sameDraft = await page.getByLabel('Event bio', { exact: true }).inputValue() === BIO &&
        await page.getByLabel('Event photo URL', { exact: true }).inputValue() === PHOTO &&
        await page.getByLabel('Public event label (optional)', { exact: true }).inputValue() === LABEL;
      report.textareas = report.textareas && await page.getByLabel('Event bio', { exact: true }).evaluate(element => element.tagName === 'TEXTAREA' && element.maxLength === 200);
      await page.getByRole('button', { name: 'Save privately', exact: true }).click();
      await page.getByText('Event presentation saved privately.', { exact: true }).waitFor({ state: 'visible', timeout: 30000 });
      const folder = await Folder.findOne({ userId: USER_ID, name: NAME }).lean();
      report.savedDraft = folder?.cardPresentation?.headline === BIO && folder.cardPresentation.photoUrl === PHOTO && folder.cardPresentation.eventLabel === LABEL && !folder.cardPresentation.enabled;
      stage = 'publish-event-and-vcf';
      await page.getByRole('button', { name: 'Publish event code', exact: true }).click();
      await page.getByText('Event presentation published. Its sharing code is ready.', { exact: true }).waitFor({ state: 'visible', timeout: 30000 });
      const published = await (await context.request.get(`${BASE}/api/me/card`)).json();
      const contextURL = published.card.presentations.find(item => item.folderId === String(folder._id)).url;
      const eventToken = new URL(contextURL).searchParams.get('event');
      const vcf = await (await page.request.get(`${BASE}/api/card/${new URL(contextURL).pathname.split('/').pop()}?event=${eventToken}&format=vcf`)).text();
      const unfoldedVcf = vcf.replace(/\r\n /g, '');
      report.vcfEscapedBio = unfoldedVcf.includes(`NOTE:${BIO.replace(/\n/g, '\\n')}\r\n`) && !unfoldedVcf.includes(`NOTE:${BIO}\r\n`) && unfoldedVcf.includes(`URL:${published.card.url}\r\n`);
      stage = 'preexisting-collision';
      await page.getByRole('button', { name: 'New event', exact: true }).click();
      await page.getByLabel('Private event name', { exact: true }).fill(NAME);
      await page.getByLabel('Event date (optional)', { exact: true }).fill(DATE);
      await page.getByLabel('New event bio', { exact: true }).fill('QA must not replace the existing draft');
      loseNextCollision = true;
      await create.click();
      await page.waitForFunction(() => [...document.querySelectorAll('button')].some(button => button.textContent === 'Create event preview' && !button.disabled), null, { timeout: 30000 });
      await create.click();
      await page.getByText('You already have a folder with that name', { exact: true }).waitFor({ state: 'visible', timeout: 30000 });
      const unchanged = await Folder.findOne({ userId: USER_ID, name: NAME }).lean();
      report.preexistingCollisionRefused = await page.getByLabel('Private event name', { exact: true }).isVisible() && unchanged?.cardPresentation?.headline === BIO && await Folder.countDocuments({ userId: USER_ID }) === 1;
    }
    report.horizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    fs.mkdirSync(output, { recursive: true });
    await page.screenshot({ path: path.join(output, `event-retry-${phase}.png`), fullPage: true });
    await context.close();
    const recoveryPostCount = report.preexistingCollisionRefused ? report.postRequests - 2 : report.postRequests;
    report.passed = report.responseLost && recoveryPostCount === 2 && report.createdResponses === 1 && report.folderCount === 1 && report.previewRestored && report.sameDraft && report.savedDraft && report.preexistingCollisionRefused && report.baseBioPersisted && report.textareas && report.vcfEscapedBio && report.horizontalOverflow === 0 && report.consoleErrors.length === 0;
    fs.writeFileSync(path.join(output, `event-retry-${phase}.json`), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report));
    if (!report.passed) process.exitCode = 1;
  } catch (failure) {
    report.failureStage = stage;
    report.failureType = failure.name || 'error';
    fs.mkdirSync(output, { recursive: true });
    if (page) await page.screenshot({ path: path.join(output, `event-retry-${phase}-failure.png`), fullPage: true }).catch(() => {});
    fs.writeFileSync(path.join(output, `event-retry-${phase}-failure.json`), JSON.stringify(report, null, 2));
    throw failure;
  } finally {
    await browser.close(); await purge();
    const remaining = await Promise.all([User.countDocuments({ googleId: USER_ID }), Folder.countDocuments({ userId: USER_ID }), Contact.countDocuments({ userId: USER_ID }), Person.countDocuments({ userId: USER_ID }), Interaction.countDocuments({ userId: USER_ID })]);
    console.log(JSON.stringify({ retryFixtureCleanup: remaining.every(count => count === 0) }));
    await mongoose.disconnect();
  }
}
main().catch(async error => { console.error(`Browser retry check did not complete at ${stage} (${error.name || 'error'}); transport details redacted.`); await mongoose.disconnect(); process.exitCode = 1; });
