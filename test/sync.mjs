// Opens the real screens in Chrome on a pretend Firebase with slow answers. Run: npm run test:sync (CHROME=path if it is not found)
import * as esbuild from 'esbuild'; import puppeteer from 'puppeteer-core';
import fs from 'node:fs'; import path from 'node:path'; import http from 'node:http'; import os from 'node:os'; import assert from 'node:assert/strict';
import * as P from '../src/logic.js';
const CHROME = process.env.CHROME || ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome'].find(f => fs.existsSync(f));
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'po-sync-'));
await esbuild.build({ entryPoints: ['src/app.js'], bundle: true, format: 'esm', outfile: path.join(out, 'app.js'), target: 'es2020', external: ['html2canvas-pro', 'jspdf', 'write-excel-file/*'],
  plugins: [{ name: 'fake', setup(b) { b.onResolve({ filter: /^firebase\// }, a => ({ path: path.resolve('test/fake/' + a.path.split('/')[1] + '.js') })); } }] });
for (const f of fs.readdirSync('public')) fs.copyFileSync(path.join('public', f), path.join(out, f));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const srv = http.createServer((q, r) => { const f = path.join(out, path.basename(q.url.split('?')[0]) || 'index.html'); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f)); });
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const url = 'http://127.0.0.1:' + srv.address().port + '/';
const b = await puppeteer.launch({ executablePath: CHROME, headless: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const open = async F => { const p = await (await b.createBrowserContext()).newPage(); p.on('pageerror', e => { console.error(e); process.exitCode = 1; }); await p.evaluateOnNewDocument(F => { window.F = F; }, F); await p.goto(url); return p; };
const saved = (p, t) => p.evaluate(t => window.W.filter(w => w[0].startsWith(t)).map(w => w[1]), t);
const shows = (p, text) => p.evaluate(t => document.body.innerText.includes(t), text);
const act = (p, sel) => p.evaluate(s => document.querySelector(s).click(), sel);
const test = async (name, fn) => { try { await fn(); console.log('PASS ' + name); } catch (e) { process.exitCode = 1; console.log('FAIL ' + name + '\n  ' + e.message); } };

const today = P.today(), yesterday = P.addDays(today, -1);
const ben = { NationalID: 'T-0001', FullName: 'Test Person', Phone: '1', Branch: 'KH', RegDate: yesterday, Limbs: [] };
const ap = { ApptID: 'AP1', NationalID: 'T-0001', ApptDate: yesterday, Status: 'Scheduled', Purpose: 'Fitting', Branch: 'KH', ApptSlot: 'Morning' };
const cfg = P.defaultConfig(); cfg.settings.CfgVersion = P.CFG_VERSION;
const mine = P.defaultConfig(); mine.staff = [{ name: 'CustomStaff', role: 'Physio' }]; mine.lists.Donor = ['CustomDonor']; mine.settings.CfgVersion = P.CFG_VERSION;
const all = (x = {}) => Object.assign(Object.fromEntries(Object.values(P.COLL).map(c => [c, {}])), { main: { doc: cfg } }, x);
const cache = { beneficiaries: { 'T-0001': ben }, appointments: { AP1: ap } };

await test('old copy does not write No-show over an appointment checked in elsewhere', async () => {
  const p = await open({ cache, cfgCache: cfg, server: all({ appointments: { delay: 1200, docs: { AP1: { ...ap, Status: 'Attended', LinkedVisitID: 'V1' } } } }) });
  await sleep(2000); assert.deepEqual(await saved(p, 'appointments'), []);
});
await test('old copy does not write No-show over an appointment moved elsewhere', async () => {
  const p = await open({ cache, cfgCache: cfg, server: all({ appointments: { delay: 1200, docs: { AP1: { ...ap, ApptDate: P.addDays(today, 3) } } } }) });
  await sleep(2000); assert.deepEqual(await saved(p, 'appointments'), []);
});
await test('waits for visits too: the visit that day arrives last', async () => {
  const p = await open({ cache, cfgCache: cfg, server: all({ visits: { delay: 1200, docs: { V1: { VisitID: 'V1', NationalID: 'T-0001', VisitDate: yesterday, Status: 'OK' } } } }) });
  await sleep(2000); assert.deepEqual((await saved(p, 'appointments')).map(a => a.Status), ['Attended']);
});
await test('a real no-show is still marked, once everything is up to date', async () => {
  const p = await open({ cache, cfgCache: cfg, server: all() });
  await sleep(1000); assert.deepEqual((await saved(p, 'appointments')).map(a => a.Status), ['No-show']);
});
await test('offline: nothing is marked, and the app still opens with the data', async () => {
  const p = await open({ cache, cfgCache: cfg, server: {} });
  await sleep(3800); assert.deepEqual(await saved(p, 'appointments'), []); await act(p, '[data-view=people]'); assert.ok(await shows(p, 'Test Person'));
});
await test('new device on slow internet never saves the default settings', async () => {
  const p = await open({ server: all({ beneficiaries: { delay: 10, docs: { 'T-0001': ben } }, main: { delay: 1500, doc: mine } }) });
  await sleep(700); await act(p, '.gear'); await sleep(100); await act(p, '[data-act=saveStaff]'); await sleep(100);
  assert.ok(await shows(p, 'settings have not arrived')); await sleep(1500);
  assert.deepEqual(await saved(p, 'config'), []); assert.ok(await p.evaluate(() => document.querySelector('#staffTxt').value.includes('CustomStaff')));
});
await test('settings of an older version are upgraded and keep their own values', async () => {
  const old = JSON.parse(JSON.stringify(mine)); delete old.settings.CfgVersion; old.lists.WorkType = ['New prosthesis', 'Repair'];
  const p = await open({ server: all({ main: { delay: 300, doc: old } }) }); await sleep(1200);
  const w = await saved(p, 'config'); assert.equal(w.length, 1); assert.equal(w[0].lists.Donor, undefined); assert.equal(w[0].staff, undefined); await act(p, '.gear'); await sleep(100); assert.ok(await p.evaluate(() => document.querySelector('[data-list=Donor]').value === 'CustomDonor')); assert.ok(w[0].lists.WorkType.includes('Repair prosthesis'));
});
await test('saving staff saves only the staff', async () => {
  const p = await open({ server: all({ main: { doc: mine } }) }); await sleep(600); await act(p, '.gear'); await sleep(100); await act(p, '[data-act=saveStaff]'); await sleep(100);
  const w = await saved(p, 'config'); assert.equal(w.length, 1); assert.deepEqual(Object.keys(w[0]).sort(), ['_u', 'staff']);
});
await test('removed user never sees the data, and it is removed from the device', async () => {
  const p = await open({ cache, cfgCache: cfg, server: { beneficiaries: { delay: 900, deny: true } } });
  await sleep(500); assert.ok(await p.evaluate(() => document.querySelector('#app').hidden)); await sleep(900);
  assert.ok(await p.evaluate(() => !document.querySelector('#denied').hidden && document.querySelector('#app').hidden)); assert.equal(await p.evaluate(() => localStorage.getItem('fake.wiped')), '1');
});
await test('sign out removes the data from the device', async () => {
  const p = await open({ cache, cfgCache: cfg, server: all() }); await sleep(700); await act(p, '.gear'); await sleep(100); await act(p, '[data-act=logout]'); await sleep(1000);
  assert.ok(await p.evaluate(() => !document.querySelector('#login').hidden)); assert.deepEqual(await p.evaluate(() => [localStorage.getItem('fake.wiped'), localStorage.getItem('po.wipe')]), ['1', null]);
});
await test('sign out is refused while saves are waiting', async () => {
  const p = await open({ cache, cfgCache: cfg, waiting: true, server: {} }); await sleep(3600); await act(p, '.gear'); await sleep(100); await act(p, '[data-act=logout]'); await sleep(4300);
  assert.ok(await shows(p, 'Not signed out')); assert.deepEqual(await p.evaluate(() => [localStorage.getItem('fake.wiped'), document.querySelector('#app').hidden]), [null, false]);
});

/* typing while data arrives from another device */
const many = Object.fromEntries(Array.from({ length: 45 }, (_, i) => ['T-1' + String(i).padStart(3, '0'), { ...ben, NationalID: 'T-1' + String(i).padStart(3, '0'), FullName: 'Sami Number' + i }]));
const val = (p, s) => p.evaluate(s => document.querySelector(s).value, s);
const push = (p, t, d) => p.evaluate((t, d) => window.L[t](d), t, d);
for (const touch of [true, false]) await test('People search keeps the box and the cursor, ' + (touch ? 'phone' : 'computer'), async () => {
  const p = await open({ server: all({ beneficiaries: { docs: { 'T-0001': ben, ...many } } }) }); await p.setViewport({ width: touch ? 390 : 1200, height: 800, hasTouch: touch, isMobile: touch }); await p.reload(); await sleep(700);
  await act(p, '#nav [data-view=people]'); await sleep(100); await p.focus('#q'); await p.evaluate(() => { window.box = document.querySelector('#q'); });
  await p.keyboard.type('Number', { delay: 20 }); await push(p, 'beneficiaries', { 'T-0001': { ...ben, Phone: '2' } }); await sleep(150);
  await p.keyboard.press('Home'); await p.keyboard.type('Sami ', { delay: 20 });
  assert.equal(await val(p, '#q'), 'Sami Number'); assert.ok(await p.evaluate(() => document.activeElement === window.box && document.querySelector('#q') === window.box && document.querySelectorAll('#q').length === 1));
  assert.ok(await shows(p, '45 people')); assert.equal(await p.evaluate(() => document.querySelectorAll('#main tbody tr').length), 45);
});
await test('New visit search says when there are more people', async () => {
  const p = await open({ server: all({ beneficiaries: { docs: many } }) }); await sleep(600); await act(p, '[data-act=newVisit]'); await p.type('#vq', 'Sami'); assert.ok(await shows(p, 'Showing 12 of 45'));
});
const settings = async () => { const p = await open({ server: all({ main: { doc: mine } }) }); await sleep(600); await act(p, '.gear'); await sleep(100); return p; };
const typeIn = async (p, s, t) => { await p.focus(s); await p.keyboard.type(t); };
const other = x => { const c = JSON.parse(JSON.stringify(mine)); Object.assign(c.lists, x); return c; };
await test('Settings: typing stays when data arrives, and other lists still update', async () => {
  const p = await settings(); await typeIn(p, '[data-list=Donor]', 'Mine '); await push(p, 'main', other({ Cause: ['Other cause'] })); await push(p, 'beneficiaries', { 'T-0001': ben }); await sleep(200);
  assert.match(await val(p, '[data-list=Donor]'), /Mine/); assert.equal(await val(p, '[data-list=Cause]'), 'Other cause');
  await p.type('#setFlag', '5'); await act(p, '[data-act=saveLists]'); await sleep(200);
  const w = await saved(p, 'config'); assert.deepEqual(Object.keys(w[0].lists), ['Donor']); assert.notEqual(await val(p, '#setFlag'), '30'); // typing in another box is still there after saving the lists
});
await test('Settings: someone else changed the same list: asked first, then yours is kept', async () => {
  const p = await settings(); await typeIn(p, '[data-list=Donor]', 'Mine '); await push(p, 'main', other({ Donor: ['Theirs'] })); await sleep(200);
  await act(p, '[data-act=saveLists]'); await sleep(100); assert.ok(await shows(p, 'It is now: Theirs')); assert.deepEqual(await saved(p, 'config'), []);
  await act(p, '[data-act=saveLists]'); await sleep(100); assert.match((await saved(p, 'config'))[0].lists.Donor[0], /Mine/);
});
await test('Settings: a comma in a staff name or component is refused, and the typing stays', async () => {
  const p = await settings(); await typeIn(p, '[data-list=Components]', 'Foot, left '); await act(p, '[data-act=saveLists]'); await sleep(100); assert.ok(await shows(p, 'has a comma')); assert.match(await val(p, '[data-list=Components]'), /Foot, left/);
  await p.evaluate(() => { document.querySelector('#staffTxt').value = 'A, B | Physio'; }); await act(p, '[data-act=saveStaff]'); await sleep(100); assert.deepEqual(await saved(p, 'config'), []);
});
await test('Detailed report keeps the chosen branch when data arrives', async () => {
  const p = await open({ server: all() }); await sleep(600); await act(p, '#nav [data-view=reports]'); await sleep(100); await act(p, '[data-sub=detail]'); await sleep(100); await p.select('#repForm [name=branch]', 'ZW');
  await push(p, 'beneficiaries', { 'T-0001': ben }); await sleep(200); assert.equal(await val(p, '#repForm [name=branch]'), 'ZW');
});
await b.close(); srv.close(); fs.rmSync(out, { recursive: true, force: true });
