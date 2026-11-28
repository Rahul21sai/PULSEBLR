const { chromium } = require('playwright');
const { build } = require('esbuild');
const fs = require('node:fs');
const path = require('node:path');

async function main() {
  const phase = process.argv[2] || 'check';
  if (!/^[a-z0-9-]+$/.test(phase)) throw new Error('Use a simple diagnostic phase');
  const bundle = await build({ entryPoints: ['lib/scan/outbox.ts'], bundle: true, write: false, format: 'iife', globalName: 'outboxQA', platform: 'browser' });
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.route('http://localhost:3207/__outbox_ownership_qa', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Outbox ownership QA</title>' }));
    await page.goto('http://localhost:3207/__outbox_ownership_qa');
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const report = await page.evaluate(async () => {
      const qa = window.outboxQA;
      const contact = { clientId: 'new-contact', name: 'QA reviewed person', withoutEvent: true,
        sourceProfileId: 'cp_AbCdEfGhIjKlMnOpQrSt_9', rawPayload: 'http://localhost:3207/c/AbCdEfGhIjKlMnOpQrSt_9?event=EventContextTokenAbC_9' };
      const folder = { clientId: 'new-folder', name: 'QA reviewed folder' };
      const result = {};
      let requests = 0;
      window.fetch = async () => { requests++; throw new Error('simulated offline'); };
      qa.setOutboxOwner(null);
      const unknownContact = await qa.saveContact(contact);
      const unknownFolder = await qa.saveFolder(folder);
      let queueContactRefused = false, queueFolderRefused = false;
      try { await qa.queueContact({ ...contact, clientId: 'direct-contact' }); } catch { queueContactRefused = true; }
      try { await qa.queueFolder({ ...folder, clientId: 'direct-folder' }); } catch { queueFolderRefused = true; }
      result.unknownOwnerWaitsWithoutNetworkOrStorage = unknownContact.outcome === 'lost' && unknownFolder.outcome === 'lost' && requests === 0 &&
        (await qa.pendingContacts()).length === 0 && (await qa.pendingFolders()).length === 0 && queueContactRefused && queueFolderRefused;
      result.unknownOwnerReasonKeepsReviewedFormRecoverable = /account|sign.in/i.test(unknownContact.reason || '') && /account|sign.in/i.test(unknownFolder.reason || '');
      const db = await new Promise((resolve, reject) => { const request = indexedDB.open('pulseblr-outbox', 1); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
      await new Promise((resolve, reject) => { const transaction = db.transaction(['contacts', 'folders'], 'readwrite'); transaction.objectStore('contacts').clear(); transaction.objectStore('folders').clear(); transaction.oncomplete = resolve; transaction.onerror = reject; });
      const failures = [];
      window.fetch = () => new Promise((resolve, reject) => failures.push(reject));
      qa.setOutboxOwner('account-A');
      const pendingContact = qa.saveContact(contact);
      const pendingFolder = qa.saveFolder(folder);
      qa.setOutboxOwner('account-B');
      failures.forEach(reject => reject(new Error('deferred network failure')));
      await Promise.all([pendingContact, pendingFolder]);
      const contacts = await qa.pendingContacts(), folders = await qa.pendingFolders();
      result.deferredFailureRetainsOriginalOwner = contacts[0]?.queuedFor === 'account-A' && folders[0]?.queuedFor === 'account-A';
      result.immutableSourceAndEventContextPreserved = contacts[0]?.sourceProfileId === contact.sourceProfileId && contacts[0]?.rawPayload === contact.rawPayload && contacts[0]?.withoutEvent === true;
      const sent = [];
      window.fetch = async (url, init) => {
        const body = JSON.parse(init.body); sent.push(body);
        return new Response(JSON.stringify({ folders: body.folders.map(item => ({ clientId: item.clientId, ok: true, id: 'folder-id' })),
          contacts: body.contacts.map(item => ({ clientId: item.clientId, ok: true, id: 'contact-id' })), saved: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      };
      await qa.drain({ force: true });
      result.newCapturesNeverDrainIntoOtherAccount = sent.length === 0 && (await qa.pendingContacts()).length === 1 && (await qa.pendingFolders()).length === 1;
      await new Promise((resolve, reject) => { const transaction = db.transaction('contacts', 'readwrite'); transaction.objectStore('contacts').put({ clientId: 'legacy-contact', name: 'Legacy reviewed person', folderId: '507f1f77bcf86cd799439011', queuedAt: Date.now() }); transaction.oncomplete = resolve; transaction.onerror = reject; });
      const sentBeforeLegacy = sent.length;
      await qa.drain({ force: true });
      result.legacyUnstampedMigrationStillSupported = sent.length === sentBeforeLegacy + 1 && sent.at(-1).contacts.length === 1 && sent.at(-1).contacts[0].clientId === 'legacy-contact' &&
        !(await qa.pendingContacts()).some(item => item.clientId === 'legacy-contact') && (await qa.pendingContacts()).some(item => item.clientId === contact.clientId && item.queuedFor === 'account-A');
      db.close();
      result.passed = Object.values(result).every(value => value === true);
      return result;
    });
    const output = path.resolve('docs/verification/hobnob-parity');
    fs.mkdirSync(output, { recursive: true });
    fs.writeFileSync(path.join(output, `outbox-ownership-${phase}.json`), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report));
    if (!report.passed) process.exitCode = 1;
    await context.close();
  } finally { await browser.close(); }
}
main().catch(error => { console.error(`Outbox ownership diagnostic did not complete (${error.name}); details redacted.`); process.exitCode = 1; });
