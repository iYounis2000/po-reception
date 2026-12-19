// Several devices on the Firebase emulator, with the real firestore.rules (a local pretend database: nothing real is touched).
// Run: npm run test:emulator   (needs Java and Chrome; CHROME=path if it is not found)
import * as esbuild from 'esbuild'; import puppeteer from 'puppeteer-core'; import { spawn } from 'node:child_process';
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http'; import os from 'node:os'; import assert from 'node:assert/strict'; import { readRow } from '../src/rows.js'; import { emptyStore } from '../src/logic.js';
const CHROME = process.env.CHROME || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'].find(f => fs.existsSync(f));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const until = async (what, fn, ms = 20000) => { const end = Date.now() + ms; for (;;) { try { if (await fn()) return; } catch (e) { /* page is loading */ } if (Date.now() > end) throw new Error('waited too long for: ' + what); await sleep(200); } };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'po-emu-'));

/* the app, pointed at the emulator */
const out = path.join(dir, 'app'); fs.mkdirSync(out);
await esbuild.build({ entryPoints: ['src/app.js'], bundle: true, format: 'esm', outfile: path.join(out, 'app.js'), target: 'es2020', external: ['html2canvas-pro', 'jspdf', 'write-excel-file/*'] });
for (const f of fs.readdirSync('public')) fs.copyFileSync(path.join('public', f), path.join(out, f));
fs.writeFileSync(path.join(out, 'config.js'), 'window.PO_FIREBASE_CONFIG = { apiKey: "demo", authDomain: "demo-po.firebaseapp.com", projectId: "demo-po", appId: "demo" }; window.PO_EMULATOR = true;');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const srv = http.createServer((q, r) => { const f = path.join(out, path.basename(q.url.split('?')[0]) || 'index.html'); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f)); });
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const APP = 'http://127.0.0.1:' + srv.address().port + '/';

/* the emulator, with the rules of the real app */
fs.writeFileSync(path.join(dir, 'firestore.rules'), fs.readFileSync('firestore.rules', 'utf8').replace('ADMIN-EMAIL-HERE', 'admin@test.com'));
fs.writeFileSync(path.join(dir, 'firebase.json'), JSON.stringify({ firestore: { rules: 'firestore.rules' }, emulators: { auth: { host: '127.0.0.1', port: 9099 }, firestore: { host: '127.0.0.1', port: 8080 }, ui: { enabled: false } } }));
const emu = spawn(process.execPath, [path.resolve('node_modules/firebase-tools/lib/bin/firebase.js'), 'emulators:start', '--only', 'auth,firestore', '--project', 'demo-po'], { cwd: dir });
let log = ''; emu.stdout.on('data', d => { log += d; }); emu.stderr.on('data', d => { log += d; });

const DB = 'http://127.0.0.1:8080/v1/projects/demo-po/databases/(default)/documents', OWNER = { Authorization: 'Bearer owner', 'content-type': 'application/json' };
const val = v => typeof v === 'number' ? { integerValue: String(v) } : Array.isArray(v) ? { arrayValue: { values: v.map(val) } } : v && v.ts ? { timestampValue: v.ts } : v && typeof v === 'object' ? { mapValue: { fields: fields(v) } } : { stringValue: String(v) };
const fields = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, val(v)]));
const un = f => 'stringValue' in f ? f.stringValue : 'booleanValue' in f ? f.booleanValue : 'integerValue' in f ? Number(f.integerValue) : 'arrayValue' in f ? (f.arrayValue.values || []).map(un) : 'mapValue' in f ? Object.fromEntries(Object.entries(f.mapValue.fields || {}).map(([k, v]) => [k, un(v)])) : null;
const put = async (p, o) => { const r = await fetch(DB + '/' + p, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields: fields({ _u: { ts: new Date().toISOString() }, ...o }) }) }); assert.ok(r.ok, await r.text()); };
const get = async p => { const r = await fetch(DB + '/' + p, { headers: OWNER }); return r.ok ? un({ mapValue: await r.json() }) : null; };
const reset = () => fetch('http://127.0.0.1:8080/emulator/v1/projects/demo-po/databases/(default)/documents', { method: 'DELETE' });

/* a device = its own Chrome profile, so what it saved is still there after closing */
const open = [];
async function device(name, { days = 0, offline = false } = {}) {
  const b = await puppeteer.launch({ executablePath: CHROME, headless: true, userDataDir: path.join(dir, name) }); open.push(b);
  const p = (await b.pages())[0]; p.on('pageerror', e => { console.error('page error', e); process.exitCode = 1; });
  await p.evaluateOnNewDocument(days => { const R = Date; window.__days = days; window.Date = class extends R { constructor(...a) { if (a.length) super(...a); else super(R.now() + window.__days * 864e5); } static now() { return R.now() + window.__days * 864e5; } }; }, days);
  let block = offline; await p.setRequestInterception(true); p.on('request', r => block && r.url().includes(':8080') ? r.abort() : r.continue());
  await p.goto(APP);
  return { b, p, unblock: async () => { block = false; await p.evaluate(() => window.dispatchEvent(new Event('online'))); }, close: () => b.close(),
    login: async email => { await until('login', () => p.evaluate(() => !!window.__testLogin)); await p.evaluate(e => window.__testLogin(e), email); },
    shown: id => until(id + ' screen', () => p.evaluate(i => !document.querySelector('#' + i).hidden, id)),
    text: t => p.evaluate(t => document.body.innerText.includes(t), t), click: s => p.evaluate(s => document.querySelector(s).click(), s),
    online: () => until('all saved', () => p.evaluate(() => document.querySelector('#sync').textContent.includes('all saved'))),
    copy: () => p.evaluate(async () => { const n = (await indexedDB.databases()).map(d => d.name).find(x => x.startsWith('firestore/') && x.includes('demo-po')); if (!n) return 0;
      return new Promise(res => { const q = indexedDB.open(n); q.onsuccess = () => { const d = q.result, s = [...d.objectStoreNames].find(x => /^remoteDocumentsV/.test(x)); if (!s) { d.close(); return res(0); } const c = d.transaction(s).objectStore(s).count(); c.onsuccess = () => { d.close(); res(c.result); }; }; }); }) };
}
const day = n => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Gaza' }).format(new Date(Date.now() + n * 864e5));
const ben = { NationalID: 'T-000001', FullName: 'Test Person', Phone: '1', Address: 'x', Branch: 'KH', RegDate: day(0), RecordStatus: 'Complete' };
const ap = { ApptID: 'AP-1', NationalID: 'T-000001', ApptDate: day(0), ApptSlot: 'Morning', Branch: 'KH', Purpose: 'Fitting', Status: 'Scheduled', LinkedVisitID: '', CreatedAt: '' };
const CFG = { lists: { Donor: ['My donor'] }, staff: [{ name: 'Real Person', role: 'Physio' }], settings: { CfgVersion: 43, FlagDays: 45 } };
const seed = async () => { await reset(); await put('config/access', { emails: ['staff@test.com', 'gone@test.com'] }); await put('config/main', CFG); await put('beneficiaries/T-000001', ben); await put('appointments/AP-1', ap); };
const checkedInElsewhere = async () => { await put('visits/V-1', { VisitID: 'V-1', NationalID: 'T-000001', VisitDate: day(0), Branch: 'KH', LinkedApptID: 'AP-1', Status: 'OK', CreatedAt: new Date().toISOString() }); await put('appointments/AP-1', { ...ap, Status: 'Attended', LinkedVisitID: 'V-1' }); };
const test = async (name, fn) => { try { await seed(); await fn(); console.log('PASS ' + name); } catch (e) { process.exitCode = 1; console.log('FAIL ' + name + '\n  ' + e.message); } finally { await Promise.all(open.splice(0).map(b => b.close().catch(() => {}))); } };

try {
  await until('the emulator', () => log.includes('All emulators ready'), 90000).catch(e => { throw new Error(e.message + '\n' + log); });
  await test('closed overnight, opens on slow internet: a check-in on another device is kept', async () => {
    let d = await device('a'); await d.login('staff@test.com'); await d.shown('app'); await d.online(); await until('the appointment', () => d.text('Test Person')); await sleep(1000); await d.close();
    await checkedInElsewhere();
    d = await device('a', { days: 1, offline: true }); await d.shown('app'); await sleep(1500); await d.unblock(); await d.online(); await sleep(2500);
    assert.equal((await get('appointments/AP-1')).Status, 'Attended'); assert.equal((await get('appointments/AP-1')).LinkedVisitID, 'V-1');
  });
  await test('left open overnight without internet: a check-in on another device is kept', async () => {
    const d = await device('b'); await d.login('staff@test.com'); await d.shown('app'); await d.online(); await until('the appointment', () => d.text('Test Person'));
    await d.p.setOfflineMode(true); await sleep(3000); await checkedInElsewhere();
    await d.p.evaluate(() => { window.__days = 1; }); await d.click('[data-view=people]'); await sleep(1500);
    await d.p.setOfflineMode(false); await sleep(1000); await d.online(); await sleep(3000);
    assert.equal((await get('appointments/AP-1')).Status, 'Attended');
  });
  await test('a real no-show is still marked the next day', async () => {
    const d = await device('c', { days: 1 }); await d.login('staff@test.com'); await d.shown('app'); await until('No-show', async () => (await get('appointments/AP-1')).Status === 'No-show');
  });
  await test('new device on slow internet does not change the settings', async () => {
    const d = await device('d', { offline: true }); await d.login('staff@test.com'); await d.shown('app'); await d.click('.gear'); await sleep(200); await d.click('[data-act=saveStaff]'); await sleep(300);
    assert.ok(await d.text('settings have not arrived')); await d.unblock(); await d.online(); await sleep(2000);
    const c = await get('config/main'); assert.deepEqual(c.staff, CFG.staff); assert.deepEqual(c.lists.Donor, ['My donor']); assert.equal(c.settings.FlagDays, 45);
  });
  await test('sign out removes every saved record, also with a second tab open', async () => {
    const d = await device('e'); await d.login('staff@test.com'); await d.shown('app'); await d.online(); await sleep(1000); assert.ok(await d.copy() > 0);
    const t2 = await d.b.newPage(); await t2.goto(APP); await sleep(3000); await d.p.bringToFront();
    await d.click('.gear'); await sleep(200); await d.click('[data-act=logout]'); await d.shown('login');
    await until('second tab signed out', () => t2.evaluate(() => !document.querySelector('#login').hidden)); await until('the copy to be gone', async () => await d.copy() === 0);
  });
  await test('sign out is refused while a save is waiting, and the save still arrives', async () => {
    const d = await device('f'); await d.login('staff@test.com'); await d.shown('app'); await d.online(); await until('the appointment', () => d.text('Test Person')); await d.p.setOfflineMode(true); await sleep(1000);
    await d.click('[data-act=arrived]'); await sleep(300); await d.click('.gear'); await sleep(200); await d.click('[data-act=logout]'); await until('the refusal', () => d.text('Not signed out'));
    await d.p.setOfflineMode(false); await until('the check-in', async () => (await get('appointments/AP-1')).Status === 'Attended', 30000);
  });
  await test('removed user: refused without seeing the data, and the copy is removed', async () => {
    const d = await device('g'); await d.login('gone@test.com'); await d.shown('app'); await d.online(); await sleep(1000); assert.ok(await d.copy() > 0);
    await put('config/access', { emails: ['staff@test.com'] });
    await d.p.evaluateOnNewDocument(() => { window.__seen = false; setInterval(() => { const a = document.querySelector('#app'); if (a && !a.hidden) window.__seen = true; }, 10); });
    await d.p.reload(); await d.shown('denied'); assert.equal(await d.p.evaluate(() => window.__seen), false); await until('the copy to be gone', async () => await d.copy() === 0);
  });

  /* two people on the same record */
  const pair = async () => { const r = []; for (const n of ['x', 'y']) { const d = await device(n + Math.random()); await d.login('staff@test.com'); await d.shown('app'); await d.online(); await until('the person', () => d.text('Test Person')); r.push(d); } return r; };
  const go = d => d.p.evaluate(() => { const a = document.createElement('a'); a.dataset.act = 'open'; a.dataset.id = 'T-000001'; document.querySelector('#main').append(a); a.click(); });
  const editBen = async d => { await go(d); await sleep(200); await d.click('[data-act=editBen]'); await sleep(200); };
  const type = (d, f, v) => d.p.evaluate((f, v) => { const e = document.querySelector('#dlgBody [name=' + f + ']'); e.value = v; e.dispatchEvent(new Event(e.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); }, f, v);
  const chip = (d, t) => d.p.evaluate(t => { const x = [...document.querySelectorAll('#dlgBody .ch')].find(e => e.textContent.trim() === t); if (!x) throw new Error('no choice ' + t); x.click(); }, t);
  const save = async d => { await d.click('#dlgOk'); await sleep(400); return d.p.evaluate(() => document.querySelector('#dlg').open ? document.querySelector('#dlgErr').textContent : ''); };
  const person = () => get('beneficiaries/T-000001');
  await test('two forms open on one person, different details: both are kept', async () => {
    const [a, b] = await pair(); await editBen(a); await editBen(b);
    await type(a, 'Phone', '0599000111'); assert.equal(await save(a), ''); await until('the phone', async () => (await person()).Phone === '0599000111'); await sleep(1000);
    await type(b, 'Address', 'New address'); assert.equal(await save(b), ''); await until('the address', async () => (await person()).Address === 'New address');
    assert.equal((await person()).Phone, '0599000111');
  });
  await test('two forms open, same detail: the second person is asked', async () => {
    const [a, b] = await pair(); await editBen(a); await editBen(b);
    await type(a, 'Phone', '111'); assert.equal(await save(a), ''); await until('the phone', async () => (await person()).Phone === '111'); await sleep(1000);
    await type(b, 'Phone', '222'); assert.match(await save(b), /Someone else changed this.*Phone is now "111" \(you have "222"\)/); assert.equal((await person()).Phone, '111');
    assert.equal(await save(b), ''); await until('the chosen phone', async () => (await person()).Phone === '222');
  });
  await test('both offline, different details of one person: both arrive', async () => {
    const [a, b] = await pair(); await a.p.setOfflineMode(true); await b.p.setOfflineMode(true); await sleep(1000); await editBen(a); await editBen(b);
    await type(a, 'Phone', '333'); assert.equal(await save(a), ''); await type(b, 'Address', 'Offline address'); assert.equal(await save(b), '');
    await a.p.setOfflineMode(false); await until('the phone', async () => (await person()).Phone === '333', 30000); await b.p.setOfflineMode(false); await until('the address', async () => (await person()).Address === 'Offline address', 30000);
    assert.equal((await person()).Phone, '333');
  });
  await test('two people record on one visit at the same time: both sessions are kept', async () => {
    await put('visits/V-1', { VisitID: 'V-1', NationalID: 'T-000001', VisitDate: day(0), Branch: 'KH', Donor: 'My donor', SessionTypes: '', StaffNames: '', StaffInvolved: '', Status: 'OK', CreatedAt: new Date().toISOString() });
    const [a, b] = await pair(); for (const d of [a, b]) { await until('the visit', () => d.p.evaluate(() => !!document.querySelector('[data-act=tick]'))); await d.click('[data-act=tick]'); await sleep(200); }
    await chip(a, 'Fitting'); assert.equal(await save(a), ''); await until('Fitting', async () => (await get('visits/V-1')).SessionTypes === 'Fitting'); await sleep(1000);
    await chip(b, 'Physiotherapy'); assert.equal(await save(b), ''); await until('both', async () => (await get('visits/V-1')).SessionTypes === 'Fitting, Physiotherapy');
  });
  /* v4.3.7: both offline on one visit, and one visit per person per day */
  const live = async c => { const r = await fetch(DB + '/' + c + '?pageSize=300', { headers: OWNER }); return ((await r.json()).documents || []).map(d => un({ mapValue: d })).filter(x => x.Status !== 'Voided'); };
  const offline = async (...ds) => { for (const d of ds) await d.p.setOfflineMode(true); await sleep(1000); };
  const online = async (...ds) => { for (const d of ds) { await d.p.setOfflineMode(false); await d.p.evaluate(() => window.dispatchEvent(new Event('online'))); } };
  await test('both offline, two sessions and two notes on one visit: all are kept', async () => {
    await put('visits/V-1', { VisitID: 'V-1', NationalID: 'T-000001', VisitDate: day(0), Branch: 'KH', Donor: 'My donor', SessionTypes: '', StaffNames: '', StaffInvolved: '', Notes: '', Status: 'OK', CreatedAt: new Date().toISOString() });
    const [a, b] = await pair(); await offline(a, b);
    for (const [d, t] of [[a, 'Fitting'], [b, 'Physiotherapy']]) { await d.click('[data-act=tick]'); await sleep(300); await chip(d, t); await type(d, 'Notes', 'note ' + t); assert.equal(await save(d), ''); }
    await online(a); await sleep(2000); await online(b);
    await until('both sessions', async () => { const v = await get('visits/V-1'); return v && v._add && v._add.SessionTypes && Object.keys(v._add.SessionTypes).length === 2; }, 30000);
    const c = await device('check' + Math.random()); await c.login('staff@test.com'); await c.shown('app'); await c.online(); await until('the visit', () => c.text('Test Person'));
    const v = await c.p.evaluate(() => [...document.querySelectorAll('#main td.small')].map(x => x.textContent).join(' '));
    assert.match(v, /Fitting/); assert.match(v, /Physiotherapy/);
  });
  await test('both offline, same person and day (Start visit on one, Check in on the other): one visit', async () => {
    const [a, b] = await pair(); await offline(a, b);
    await a.p.evaluate(() => { const x = document.createElement('button'); x.dataset.act = 'walkin'; x.dataset.id = 'T-000001'; document.body.append(x); x.click(); }); await sleep(400); await a.click('#dlgCancel');
    await b.click('[data-act=arrived]'); await sleep(400);
    await online(a, b); await sleep(1000); await a.online(); await b.online(); await sleep(2000);
    const vs = await live('visits'); assert.equal(vs.length, 1, 'visits: ' + vs.map(x => x.VisitID).join(', '));
    assert.equal((await get('appointments/AP-1')).LinkedVisitID, vs[0].VisitID);
  });
  await test('a referral saves the branch where it was made', async () => {
    const [a] = await pair(); await go(a); await sleep(200);
    await a.click('[data-act=ref]'); await sleep(300); await chip(a, 'Out').catch(() => {}); await type(a, 'Organization', 'ICRC'); assert.equal(await save(a), '');
    await until('the referral', async () => (await live('referrals')).length === 1);
    assert.equal((await live('referrals'))[0].Branch, 'KH');
  });

  /* v4.3.8: the same visit or assessment saved by two offline devices: nobody's work is lost */
  const walk = d => d.p.evaluate(() => { const x = document.createElement('button'); x.dataset.act = 'walkin'; x.dataset.id = 'T-000001'; document.body.append(x); x.click(); });
  const seen = async (k, c) => { const x = await fetch(DB + '/' + c + '?pageSize=300', { headers: OWNER }); return ((await x.json()).documents || []).map(d => readRow(emptyStore(), k, d.name.split('/').pop(), un({ mapValue: d }))); }; // as the app shows it
  const offPair = async noAppt => { const [a, b] = await pair(); if (noAppt) { await put('appointments/AP-1', { ...ap, Status: 'Cancelled' }); await sleep(1200); } await offline(a, b); return [a, b]; };
  const sync = async (first, second) => { await online(first); await sleep(2500); await online(second); await sleep(3500); };
  const remove = async d => { await d.click('[data-act=void]'); await sleep(300); await type(d, 'reason', 'mistake'); assert.equal(await save(d), ''); };
  for (const realFirst of [true, false]) await test('a visit opened by mistake and removed offline does not remove a colleague\'s visit (' + (realFirst ? 'removal last' : 'removal first') + ')', async () => {
    const [a, b] = await offPair(true); await walk(a); await sleep(400); await a.click('#dlgCancel'); await sleep(300); await remove(a);
    await walk(b); await sleep(400); await chip(b, 'Fitting'); assert.equal(await save(b), ''); await (realFirst ? sync(b, a) : sync(a, b));
    const v = (await seen('visits', 'visits')).filter(x => x.Status === 'OK'); assert.equal(v.length, 1); assert.equal(v[0].SessionTypes, 'Fitting'); assert.equal(v[0].Notes, '');
    for (const d of [a, b]) assert.ok(await d.text('Fitting'));
    await b.click('.gear'); await b.click('#nav [data-view=today]'); await sleep(200); // removed by someone who sees it all: really removed
    await go(b); await sleep(300); await b.click('[data-act=void][data-k=visits]'); await sleep(300); await type(b, 'reason', 'really'); assert.equal(await save(b), ''); await sleep(1500);
    assert.equal((await seen('visits', 'visits')).filter(x => x.Status === 'OK').length, 0);
  });
  await test('recording offline on a visit that a colleague removes: the recorded work stays', async () => {
    const [a, b] = await pair(); await put('appointments/AP-1', { ...ap, Status: 'Cancelled' }); await walk(a); await sleep(400); await a.click('#dlgCancel'); await until('the visit on both', () => b.p.evaluate(() => !!document.querySelector('[data-act=tick]'))); await offline(a, b);
    await remove(a); await b.click('[data-act=tick]'); await sleep(300); await chip(b, 'Fitting'); assert.equal(await save(b), ''); await sync(b, a);
    const v = (await seen('visits', 'visits')).filter(x => x.Status === 'OK'); assert.equal(v.length, 1); assert.equal(v[0].SessionTypes, 'Fitting');
  });
  await test('a visit removed online stays removed on the other device', async () => {
    const [a, b] = await pair(); await put('appointments/AP-1', { ...ap, Status: 'Cancelled' }); await walk(a); await sleep(400); await a.click('#dlgCancel'); await until('the visit on both', () => b.p.evaluate(() => !!document.querySelector('[data-act=tick]')));
    await remove(b); await until('it is gone', () => a.p.evaluate(() => !document.querySelector('[data-act=tick]')));
  });
  for (const diags of [['Infection of the stump', ''], ['', 'Infection of the stump'], ['First', 'Second']]) await test('both offline, two assessments on one visit: one assessment, no details lost (' + diags.map(x => x || 'empty').join(' + ') + ')', async () => {
    await put('visits/V-1', { VisitID: 'V-1', NationalID: 'T-000001', VisitDate: day(0), Branch: 'KH', Donor: 'My donor', SessionTypes: '', StaffNames: '', StaffInvolved: '', Notes: '', Status: 'OK', CreatedAt: new Date().toISOString() });
    const [a, b] = await offPair(); for (const [d, x] of [[a, diags[0]], [b, diags[1]]]) { await d.click('[data-act=tick]'); await sleep(300); await chip(d, 'Assessment'); await sleep(200); await type(d, 'Action', 'Waiting list'); if (x) await type(d, 'Diagnosis', x); assert.equal(await save(d), ''); }
    await sync(a, b); const as = await seen('assess', 'assessments'); assert.equal(as.length, 1);
    if (diags.every(Boolean)) { assert.ok(diags.includes(as[0].Diagnosis)); assert.match(as[0].Notes, new RegExp('Also recorded on another device: Diagnosis: ' + diags.find(x => x !== as[0].Diagnosis))); }
    else assert.equal(as[0].Diagnosis, 'Infection of the stump');
  });
  await test('opening a visit offline does not erase what a colleague recorded on it (MHPSS format, outcome)', async () => {
    const [a, b] = await offPair(true); await walk(a); await sleep(400); await chip(a, 'MHPSS session'); await sleep(200); await chip(a, 'Group'); await chip(a, 'Other'); assert.equal(await save(a), '');
    await walk(b); await sleep(400); await b.click('#dlgCancel'); await sync(a, b);
    const v = await seen('visits', 'visits'); assert.equal(v.length, 1); assert.equal(v[0].MHPSSFormat, 'Group'); assert.equal(v[0].SessionTypes, 'MHPSS session'); assert.equal(v[0].VisitOutcome, 'Other');
  });
  await test('undo a void: the visit, its assessment and its appointment are back on both devices, and can be voided again', async () => {
    const [a, b] = await pair(); await a.click('[data-act=arrived]'); await sleep(400); if (await a.p.evaluate(() => document.querySelector('#dlg').open)) await a.click('#dlgCancel');
    await a.click('[data-act=tick]'); await sleep(300); await chip(a, 'Assessment'); await sleep(200); await type(a, 'Action', 'Waiting list'); await type(a, 'Diagnosis', 'Dx'); assert.equal(await save(a), '');
    await until('the assessment', async () => (await seen('assess', 'assessments')).length === 1); await go(a); await sleep(300);
    const state = async () => JSON.stringify([(await seen('visits', 'visits')).map(v => [v.Status, v.SessionTypes, v.Notes]), (await seen('assess', 'assessments')).map(x => [x.Status, x.Diagnosis, x.Notes]), (await get('appointments/AP-1')).Status]);
    const before = await state();
    for (let i = 0; i < 2; i++) {
      await a.click('[data-act=void][data-k=visits]'); await sleep(300); await type(a, 'reason', 'mistake'); assert.equal(await save(a), ''); await until('voided', async () => (await get('appointments/AP-1')).Status === 'Scheduled'); assert.ok((await seen('visits', 'visits')).every(v => v.Status === 'Voided'));
      await a.click('[data-act=restore][data-k=visits]'); await sleep(300); assert.equal(await save(a), ''); await until('restored', async () => (await get('appointments/AP-1')).Status === 'Attended'); await sleep(800); assert.equal(await state(), before);
    }
    await go(b); await sleep(800); assert.ok(await b.text('Dx')); assert.ok(await b.p.evaluate(() => !document.querySelector('[data-act=restore]')));
    await a.click('[data-act=editPastAppt]'); await sleep(300); assert.ok(await a.p.evaluate(() => ['ApptDate', 'Branch', 'Status'].every(n => document.querySelector('#dlgBody [name=' + n + ']')))); await type(a, 'Notes', 'checked'); assert.equal(await save(a), ''); await until('the note', async () => (await get('appointments/AP-1')).Notes === 'checked');
    await a.click('[data-act=editBen]'); await sleep(300); await a.p.evaluate(v => { const e = document.querySelector('#dlgBody [name=RegDate]'); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); }, day(-40)); assert.equal(await save(a), ''); await until('the date', async () => (await person()).RegDate === day(-40));
  });
} finally { await Promise.all(open.map(b => b.close().catch(() => {}))); srv.close(); emu.kill('SIGINT'); await Promise.race([new Promise(r => emu.on('exit', r)), sleep(10000)]); fs.rmSync(dir, { recursive: true, force: true }); }
