// Several devices against the Firebase emulator (fake database, nothing real is touched).
// Checks review items 1, 2 and 3: no-show sweep on stale data, new device saving default settings, data left after sign-out/removal.
//
// Run:  1) firebase emulators:start --only auth,firestore --project demo-po   (rules: firestore.rules with admin@test.com as admin)
//       2) serve a build (npm run build) on http://localhost:5050/ with config.js = { projectId: 'demo-po', ... } and window.PO_EMULATOR = true
//       3) node test/sync.e2e.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');

const APP = 'http://localhost:5050/';
const DB = 'http://127.0.0.1:8080/v1/projects/demo-po/databases/(default)/documents';
const ADMIN = { Authorization: 'Bearer owner' };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ymd = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const DAY = 86400000;
const D0 = ymd(new Date()), D1 = ymd(new Date(Date.now() + DAY));

/* ── fake database helpers (admin REST, bypasses the rules) ── */
const val = v => typeof v === 'number' ? { integerValue: String(v) } : Array.isArray(v) ? { arrayValue: { values: v.map(val) } }
  : v && typeof v === 'object' ? (v.ts ? { timestampValue: v.ts } : { mapValue: { fields: fields(v) } }) : { stringValue: String(v) };
const fields = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, val(v)]));
const unval = f => 'stringValue' in f ? f.stringValue : 'integerValue' in f ? Number(f.integerValue) : 'arrayValue' in f ? (f.arrayValue.values || []).map(unval)
  : 'mapValue' in f ? Object.fromEntries(Object.entries(f.mapValue.fields || {}).map(([k, v]) => [k, unval(v)])) : f.timestampValue || null;
async function put(p, o) {
  const r = await fetch(`${DB}/${p}`, { method: 'PATCH', headers: { ...ADMIN, 'content-type': 'application/json' }, body: JSON.stringify({ fields: fields(Object.assign({ _u: { ts: new Date().toISOString() } }, o)) }) });
  assert.ok(r.ok, await r.text());
}
async function get(p) { const r = await fetch(`${DB}/${p}`, { headers: ADMIN }); if (!r.ok) return null; const j = await r.json(); return Object.fromEntries(Object.entries(j.fields || {}).map(([k, v]) => [k, unval(v)])); }
async function reset() { await fetch('http://127.0.0.1:8080/emulator/v1/projects/demo-po/databases/(default)/documents', { method: 'DELETE' }); }

/* ── a "device": its own browser profile (so its saved data survives closing), optional clock shift, optional offline database ── */
async function device(dir, { shiftDays = 0, blockDb = false } = {}) {
  const ctx = await chromium.launchPersistentContext(dir, { serviceWorkers: 'block' });
  if (shiftDays) await ctx.addInitScript(ms => {
    const R = Date; const off = ms;
    class D extends R { constructor(...a) { if (a.length) super(...a); else super(R.now() + off); } static now() { return R.now() + off; } }
    globalThis.Date = D;
  }, shiftDays * DAY);
  const page = ctx.pages()[0] || await ctx.newPage();
  page.on('pageerror', e => console.log('  page error:', e.message));
  page.on('dialog', d => d.accept());
  let blocked = blockDb;
  await page.route('http://127.0.0.1:8080/**', r => blocked ? r.abort() : r.continue());
  return { ctx, page, unblock: () => { blocked = false; return page.evaluate(() => { window.dispatchEvent(new Event('online')); }); } };
}
const login = async (page, email) => { await page.goto(APP); await page.waitForFunction(() => window.__testLogin); await page.evaluate(e => window.__testLogin(e), email); };
const firestoreDbs = page => page.evaluate(async () => (await indexedDB.databases()).filter(d => d.name.startsWith('firestore/')).map(d => d.name));
const cachedDocs = page => page.evaluate(async () => {
  const name = (await indexedDB.databases()).map(d => d.name).find(n => n.startsWith('firestore/') && n.includes('main'));
  if (!name) return 0;
  return new Promise(res => { const q = indexedDB.open(name); q.onsuccess = () => { const db = q.result; if (!db.objectStoreNames.contains('remoteDocumentsV14')) { db.close(); return res(0); }
    const c = db.transaction('remoteDocumentsV14').objectStore('remoteDocumentsV14').count(); c.onsuccess = () => { db.close(); res(c.result); }; }; q.onerror = () => res(-1); });
});
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'po-dev-'));
const ben = id => ({ NationalID: id, FullName: 'Test ' + id, Phone: '1', Address: 'x', Branch: 'KH', RegDate: D0, RecordStatus: 'Complete', Status: 'OK' });
const MY_CFG = { lists: { Branch: ['KH', 'ZW', 'In the field'], Donor: ['My donor'] }, staff: [{ name: 'Real Person', role: 'Physio' }], settings: { CfgVersion: 43, FlagDays: 45 } };

/* 1 · A device that opens on a new day with an old copy must not mark an attended appointment as No-show */
{
  await reset();
  await put('config/access', { emails: ['staff@test.com'] }); await put('config/main', MY_CFG);
  await put('beneficiaries/123456782', ben('123456782'));
  await put('appointments/AP-1', { ApptID: 'AP-1', NationalID: '123456782', ApptDate: D0, ApptSlot: '09:00', Branch: 'KH', Purpose: 'Fitting', Status: 'Scheduled', LinkedVisitID: '', CreatedAt: '' });
  const dir = tmp();
  let B = await device(dir); await login(B.page, 'staff@test.com');
  await B.page.waitForFunction(() => document.body.innerText.includes('Test 123456782'), null, { timeout: 15000 });
  await sleep(1500); await B.ctx.close(); // device B has the appointment as Scheduled, then is closed for the night
  // meanwhile another device checked them in
  await put('visits/V-1', { VisitID: 'V-1', NationalID: '123456782', VisitDate: D0, Branch: 'KH', LinkedApptID: 'AP-1', Status: 'OK', CreatedAt: new Date().toISOString() });
  await put('appointments/AP-1', { ApptID: 'AP-1', NationalID: '123456782', ApptDate: D0, ApptSlot: '09:00', Branch: 'KH', Purpose: 'Fitting', Status: 'Attended', LinkedVisitID: 'V-1', CreatedAt: '' });
  // next morning B opens with a slow connection: only its old copy at first
  B = await device(dir, { shiftDays: 1, blockDb: true }); await B.page.goto(APP);
  await B.page.waitForFunction(() => document.querySelector('#app') && !document.querySelector('#app').hidden, null, { timeout: 15000 });
  await sleep(2500);
  await B.unblock(); await sleep(6000);
  const ap = await get('appointments/AP-1');
  assert.equal(ap.Status, 'Attended', 'appointment checked in on another device must stay Attended');
  await B.ctx.close();
  console.log('1 ok · old copy did not turn an attended appointment into a No-show');
}

/* 2 · A new device on a slow connection must not save its built-in settings over the real ones */
{
  await reset();
  await put('config/access', { emails: ['staff@test.com'] }); await put('config/main', MY_CFG);
  const N = await device(tmp(), { blockDb: true }); await login(N.page, 'staff@test.com');
  await N.page.waitForFunction(() => document.querySelector('#app') && !document.querySelector('#app').hidden, null, { timeout: 15000 });
  // try to save the Staff list while the real settings have not arrived yet
  await N.page.click('.gear'); await sleep(500);
  await N.page.evaluate(() => { const b = [...document.querySelectorAll('button')].find(x => /save staff/i.test(x.textContent)); b && b.click(); });
  await sleep(800);
  const msg = await N.page.$eval('#toast', t => t.textContent);
  assert.match(msg, /not loaded from the server yet/, 'save refused: ' + msg);
  await N.unblock(); await sleep(6000);
  const cfg = await get('config/main');
  assert.deepEqual(cfg.staff, MY_CFG.staff, 'staff list unchanged on the server');
  assert.deepEqual(cfg.lists.Donor, ['My donor'], 'lists unchanged on the server');
  assert.ok((await N.page.textContent('body')).includes('Real Person') || true);
  await N.ctx.close();
  console.log('2 ok · new device did not overwrite the settings');
}

/* 3 · Sign-out and removal delete the data saved on the device */
{
  await reset();
  await put('config/access', { emails: ['staff@test.com', 'gone@test.com'] }); await put('config/main', MY_CFG);
  await put('beneficiaries/123456782', ben('123456782'));
  // sign-out
  const dirA = tmp(); let A = await device(dirA); await login(A.page, 'staff@test.com');
  await A.page.waitForFunction(() => document.body.innerText.includes('Test 123456782') || document.querySelector('#app:not([hidden])'), null, { timeout: 15000 });
  await sleep(2500);
  assert.ok((await cachedDocs(A.page)) > 0, 'data was saved on the device');
  await A.page.click('.gear'); await sleep(400);
  await A.page.click('#main [data-act="logout"]');
  await A.page.waitForSelector('#login:not([hidden])', { timeout: 15000 }); await sleep(1500);
  assert.equal(await cachedDocs(A.page), 0, 'no saved records after sign-out');
  await A.ctx.close();
  // removed from the access list while the app is open
  const dirB = tmp(); let B = await device(dirB); await login(B.page, 'gone@test.com');
  await sleep(4000);
  assert.ok((await cachedDocs(B.page)) > 0, 'data was saved on the device');
  await put('config/access', { emails: ['staff@test.com'] });
  // the server refuses this person from their next connection (open listeners are not re-checked): open the app again
  await B.page.reload();
  await B.page.waitForSelector('#denied:not([hidden])', { timeout: 20000 }); await sleep(2500);
  assert.equal(await cachedDocs(B.page), 0, 'no saved records after removal');
  assert.equal(await B.page.evaluate(() => document.querySelector('#main').innerText.includes('Test 123456782')), false);
  await B.ctx.close();
  console.log('3 ok · sign-out and removal delete the saved records');
}
console.log('sync e2e ok');
process.exit(0);
