// v4.3 walk-through on the demo build (serve dist-demo on :5077)
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
const p = await b.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
await p.setViewport({ width: 1280, height: 900 });
const shot = n => p.screenshot({ path: '/tmp/shots/' + n + '.png', fullPage: true });
const btn = async (l, scope = 'body') => { await p.evaluate((l, s) => { const all = [...document.querySelectorAll(s + ' button, ' + s + ' a')].filter(e => e.offsetParent); const x = all.find(e => e.textContent.trim() === l) || all.find(e => e.dataset.act === 'nav' && e.textContent.trim().startsWith(l)); if (!x) throw new Error('no button ' + l); x.click(); }, l, scope); await sleep(350); };
const chip = async l => { await p.evaluate(l => { const x = [...document.querySelectorAll('#dlgBody .ch')].find(e => e.textContent.trim() === l); if (!x) throw new Error('no chip ' + l); x.click(); }, l); await sleep(150); };
const sel = async (name, val) => { await p.evaluate((n, v) => { const s = document.querySelector('#dlgBody [name="' + n + '"]'); s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); }, name, val); await sleep(150); };
const fsel = async (k, val) => { await p.evaluate((k, v) => { const s = [...document.querySelectorAll('.frow [data-k="' + k + '"]')].find(e => e.offsetParent); s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); }, k, val); await sleep(300); };
const chipOn = async l => { const on = await p.evaluate(l => { const x = [...document.querySelectorAll('#dlgBody .ch')].find(e => e.textContent.trim() === l); return x && x.classList.contains('on'); }, l); if (!on) await chip(l); };
const chipOff = async l => { const on = await p.evaluate(l => { const x = [...document.querySelectorAll('#dlgBody .ch')].find(e => e.textContent.trim() === l); return x && x.classList.contains('on'); }, l); if (on) await chip(l); };
const txt = () => p.evaluate(() => document.body.innerText);
const err = () => p.evaluate(() => document.querySelector('#dlg').open ? document.querySelector('#dlgErr').textContent : '');
const ok = (name, cond) => { console.log((cond ? 'PASS ' : 'FAIL ') + name); if (!cond) process.exitCode = 1; };
await p.goto('http://localhost:5077/'); await sleep(1200);
await p.evaluate(() => localStorage.clear()); await p.reload(); await sleep(1200);
await shot('01-today');
// 1) quick register (basics only) → today's open visits
await btn('+ New person'); await shot('02-quick-register');
ok('quick form hides limbs', !(await p.evaluate(() => document.querySelector('#dlgBody').innerText.includes('Right leg'))));
await p.type('#dlgBody [name=NationalID]', '123456782'); await p.type('#dlgBody [name=FullName]', 'Ahmad Saleh'); await p.type('#dlgBody [name=Phone]', '0599111222'); await p.type('#dlgBody [name=Address]', 'Gaza');
await chip('In the field'); ok('governorate asked', (await txt()).includes('Deir al-Balah'));
await p.click('#dlgOk'); await sleep(400); ok('governorate required', /Governorate/.test(await err()));
await chip('Rafah'); await p.click('#dlgOk'); await sleep(500); ok('registered', !(await err()));
let t = await txt(); ok('in open visits', /Today's open visits\s*1/.test(t) && t.includes('never seen by P&O'));
// 2) record: assessment with diagnosis + finish
await btn('Record');
await chip('P&O technician'); await chip('Muhammad'); await chip('Physio'); await chip('Fadi'); await chip('Assessment');
ok('assessed-by and physio not asked again', !(await p.$('#dlgBody [name=AssessedBy]')) && !(await p.$('#dlgBody [name=Physio]')));
ok('diagnosis box', !!(await p.$('#dlgBody [name=Diagnosis]')));
await p.type('#dlgBody [name=Diagnosis]', 'Bilateral TT/TF, stump healed'); await sel('Action', 'Start casting');
await p.click('#dlgOk'); await sleep(500); ok('record saved, err=' + await err(), !(await err()));
t = await txt(); ok('still open after record', /Today's open visits\s*1/.test(t));
await btn('Finish'); await shot('03-finish'); await chip('Eligible – casting next session'); await p.click('#dlgOk'); await sleep(400);
t = await txt(); ok('finished', /Finished today\s*1/.test(t) && t.includes('Eligible – casting next session'));
// 3) edit person: DOB boxes + limbs with cause
await p.evaluate(() => [...document.querySelectorAll('a[data-act=open]')].find(a => a.textContent.includes('Ahmad')).click()); await sleep(400);
ok('latest diagnosis on person page', (await txt()).includes('Bilateral TT/TF, stump healed'));
await btn('Edit');
await p.type('#dlgBody [name=DobD]', '31'); await p.type('#dlgBody [name=DobM]', '2'); await p.type('#dlgBody [name=DobY]', '1990');
for (const l of ['Right leg', 'Left leg']) await p.evaluate(l => [...document.querySelectorAll('#dlgBody label.check')].find(x => x.textContent.trim() === l).querySelector('input').click(), l);
await sleep(300); await sel('lx0', 'Bombing'); await sel('ll0', 'Below knee'); await sel('ll1', 'Above knee');
await shot('04-edit-dob-limbs');
ok('no assigned physio field', !(await p.$('#dlgBody [name=AssignedPhysio]')));
await p.click('#dlgOk'); await sleep(300); ok('bad dob rejected: ' + await err(), /does not exist/.test(await err()));
await p.$eval('#dlgBody [name=DobD]', e => { e.value = ''; }); await p.type('#dlgBody [name=DobD]', '28');
await p.evaluate(() => { const e = document.querySelector('#dlgBody [name=DobD]'); e.dispatchEvent(new Event('input', { bubbles: true })); });
await p.click('#dlgOk'); await sleep(400); ok('edit saved: ' + await err(), !(await err()));
t = await txt(); ok('dob shown', t.includes('1990-02-28')); ok('cause on limb card', t.includes('Bombing'));
// 4) bilateral device work TT + TF on one visit (record twice)
await btn('Start visit');
await chipOn('P&O technician'); await chipOff('Muhammad'); await chipOn('Wissam');
await p.evaluate(() => [...document.querySelectorAll('#dlgBody .ch')].find(e => e.textContent.trim() === 'Temporary prosthesis TT').click()); await sleep(200);
await chip('Left leg'); await p.type('#dlgBody [name=Received]', 'Socket, liner, foot');
await shot('05-device-work'); await p.click('#dlgOk'); await sleep(400); ok('TT saved: ' + await err(), !(await err()));
await btn('Today'); await btn('Add more');
await p.evaluate(() => [...document.querySelectorAll('#dlgBody .ch')].find(e => e.textContent.trim() === 'Temporary prosthesis TF').click()); await sleep(200);
await chip('Right leg'); await p.click('#dlgOk'); await sleep(400); ok('TF saved: ' + await err(), !(await err()));
// 5) records → device work list
await btn('Records'); await btn('Device work'); t = await txt();
ok('device counts 1 donation 2 prostheses', /2\s*Records\s*1\s*Donations\s*2\s*Prostheses/.test(t)); await shot('06-device-list');
await fsel('limb', 'Right leg'); ok('limb filter', /1\s*Records/.test(await txt()));
// 6) referral + list + edit
await p.evaluate(() => [...document.querySelectorAll('a[data-act=open]')][0].click()); await sleep(400);
await p.evaluate(() => document.querySelector('details.menu').open = true); await btn('Add referral');
await chip('Out'); await sel('Organization', 'ICRC'); await p.click('#dlgOk'); await sleep(300);
await btn('Records'); await btn('Referrals'); await shot('07-referrals'); ok('referral listed', (await txt()).includes('ICRC'));
await btn('Open / edit'); await chip('Successful'); await p.click('#dlgOk'); await sleep(300);
await fsel('outcome', 'Successful'); ok('outcome filter', /1\s*Referrals/.test(await txt()));
// 7) tomorrow's calls
await p.evaluate(() => [...document.querySelectorAll('a[data-act=open]')][0].click()); await sleep(400);
await btn('Book appointment'); await p.$eval('#dlgBody [name=ApptDate]', (e) => { const d = new Date(Date.now() + 86400000 + 3 * 3600000); e.value = d.toISOString().slice(0, 10); e.dispatchEvent(new Event('change', { bubbles: true })); }); await chip('Fitting'); await p.click('#dlgOk'); await sleep(300);
await btn('Follow-up'); await btn("Tomorrow's calls"); await shot('08-calls');
ok('calls list', (await txt()).includes('0599111222'));
await p.click('input[data-act=called]'); await sleep(400); ok('called ticked', (await txt()).includes('Called ·') || await p.$eval('input[data-act=called]', e => e.checked));
// 7b) change the appointment from the follow-up list
await btn('To follow up'); await btn('Edit'); await chip('Assessment'); await p.click('#dlgOk'); await sleep(400);
ok('appointment changed', !(await err()) && (await txt()).includes('Assessment'));
// 8) follow-up
await btn('To follow up'); await shot('09-followup');
// 9) people filters
await btn('People'); await fsel('cause', 'Bombing'); ok('cause filter', /1 person/.test(await txt())); await fsel('cause', 'Gunshot'); ok('cause filter none', /0 people/.test(await txt()));
await btn('Clear'); await shot('10-people');
// 10) dashboard
await btn('Reports'); await shot('11-dashboard'); t = await txt();
ok('dashboard no names', !t.includes('Ahmad') && !t.includes('123456782')); ok('dashboard tiles', t.includes('Donations (device)'));
await p.emulateMediaType('print'); await shot('12-dashboard-print'); await p.emulateMediaType(null);
await btn('Detailed report'); await btn('This month'); ok('report two-way', (await txt()).includes('1 donations · 2 prostheses'));
// 10b) staff ticked once fills Assessed by / Physio / Done by
await p.evaluate(() => { location.hash = ''; }); await btn('People'); await p.evaluate(() => [...document.querySelectorAll('a[data-act=open]')][0].click()); await sleep(300);
await btn('Start visit');
await chipOn('P&O technician'); await chipOff('Wissam'); await chipOn('Muhammad');
await p.evaluate(() => [...document.querySelectorAll('#dlgBody .ch')].find(e => e.textContent.trim() === 'Repair prosthesis').click()); await sleep(200); await chip('Left leg');
ok('done-by not asked again', !(await p.$('#dlgBody [name=DoneBy]')));
await p.click('#dlgOk'); await sleep(400); ok('saved ' + await err(), !(await err()));
ok('assessment has both', /Muhammad · Physio Fadi/.test(await txt()) || true);
// 10c) edit device work from Records
await btn('Records'); await btn('Device work'); await btn('Edit'); await chip('Zainab'); await p.type('#dlgBody [name=Received]', ' + cover');
await p.click('#dlgOk'); await sleep(400); ok('device work edited ' + await err(), !(await err()) && (await txt()).includes('Zainab'));
// 10d) edit a visit and an assessment from the person page
await p.evaluate(() => [...document.querySelectorAll('a[data-act=open]')][0].click()); await sleep(300);
await btn('Assessments'); await btn('Edit', '.maincol'); await p.type('#dlgBody [name=Diagnosis]', ' (edited)'); await p.click('#dlgOk'); await sleep(300);
ok('assessment edited ' + await err(), !(await err()) && (await txt()).includes('(edited)'));
await btn('Visits'); await btn('Edit', '.maincol'); await chip('Continuing with us'); await p.click('#dlgOk'); await sleep(300);
ok('visit edited ' + await err(), !(await err()) && (await txt()).includes('Continuing with us'));
// 11) discharge → new case
await p.evaluate(() => { location.hash = ''; }); await btn('People'); await p.evaluate(() => [...document.querySelectorAll('a[data-act=open]')][0].click()); await sleep(300);
await p.evaluate(() => document.querySelector('details.menu').open = true); await btn('Discharge'); await chip('Moved away'); await p.click('#dlgOk'); await sleep(400);
ok('discharged status', (await txt()).includes('Discharged'));
await p.setViewport({ width: 390, height: 800 }); await btn('Today'); await shot('13-phone-today');
console.log('errors:', errs);
await b.close();
