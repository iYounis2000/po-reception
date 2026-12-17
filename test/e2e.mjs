import puppeteer from 'puppeteer-core';
const B = 'http://localhost:5050/';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 900 });
const errs = [];
page.on('pageerror', e => errs.push('PAGEERR ' + e.message));
page.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text()); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
const shot = async n => page.screenshot({ path: '/tmp/shots/' + n + '.png', fullPage: true });
const click = async sel => { await page.waitForSelector(sel, { visible: true, timeout: 5000 }); await page.click(sel); await sleep(250); };
const txt = async () => page.evaluate(() => document.body.innerText);
const fill = async (name, v) => { await page.type(`#dlgBody [name="${name}"]`, v); };
const chipClick = async label => { await page.evaluate(l => { const x = [...document.querySelectorAll('#dlgBody .ch')].find(e => e.textContent.trim() === l); if (!x) throw new Error('no chip ' + l); x.click(); }, label); await sleep(150); };
const btn = async label => { await page.evaluate(l => { const x = [...document.querySelectorAll('button')].filter(b => b.offsetParent).find(e => e.textContent.trim() === l); if (!x) throw new Error('no button ' + l); x.click(); }, label); await sleep(300); };
const ok = async () => { await page.click('#dlgOk'); await sleep(400); const e = await page.$eval('#dlgErr', x => x.textContent); return e; };

await page.goto(B); await sleep(1500);
await shot('01-login');
await page.evaluate(() => window.__testLogin('admin@test.com')); await sleep(2000);
await shot('02-today-empty');
// register with arrived now
await btn('Register new person');
await fill('NationalID', '123456782'); await fill('FullName', 'أحمد علي محمد'); await fill('Phone', '0599123456'); await fill('Address', 'Gaza, Rimal');
await chipClick('Male'); await page.$eval('#dlgBody [name="DateOfBirth"]', e => { e.value = '2012-05-03'; e.dispatchEvent(new Event('change', { bubbles: true })); });
await shot('03-register-form');
let e = await ok(); console.log('register err:', JSON.stringify(e));
await shot('04-today-queue');
// bad ID check
await btn('Register new person'); await fill('NationalID', '123456789'); await fill('FullName', 'x'); await fill('Phone', '1'); await fill('Address', 'y');
e = await ok(); console.log('bad id err:', e); await page.click('#dlgCancel'); await sleep(200);
// tick what happened
await btn('Tick what happened'); await sleep(300);
await chipClick('Assessment'); await chipClick('Physiotherapy'); await chipClick('P&O technician'); await chipClick('Physio');
await chipClick('Muhammad'); await chipClick('Fadi');
await chipClick('Repair'); await chipClick('Liner'); await chipClick('Temporary');
await page.select('#dlgBody [name="Action"]', 'Start casting'); await sleep(200);
await shot('05-tick-form');
e = await ok(); console.log('tick err:', JSON.stringify(e));
await shot('06-today-done');
// open person
await page.evaluate(() => [...document.querySelectorAll('a[data-act=open]')][0].click()); await sleep(500);
await btn('Appointment'); await chipClick('Fitting'); e = await ok(); console.log('appt err:', JSON.stringify(e));
await btn('Referral'); await chipClick('Out'); await page.select('#dlgBody [name="Organization"]', 'ICRC'); e = await ok(); console.log('ref err:', JSON.stringify(e));
await shot('07-person');
// find
await page.evaluate(() => document.querySelector('[data-view=find]').click()); await sleep(300);
await page.type('#q', 'احمد'); await sleep(400); await shot('08-find');
// settings: users
await page.evaluate(() => document.querySelector('[data-view=settings]').click()); await sleep(800);
await page.$eval('#emailsTxt', t => { t.value = 'admin@test.com\nstaff@test.com'; }); await btn('Save users'); await sleep(800);
await shot('09-settings');
// reports
await page.evaluate(() => document.querySelector('[data-view=reports]').click()); await sleep(300);
await btn('Show report'); await sleep(300); await shot('10-report');
// status
await page.evaluate(() => document.querySelector('[data-view=status]').click()); await sleep(300); await shot('11-status');

// OFFLINE
await page.evaluate(() => document.querySelector('[data-view=today]').click()); await sleep(300);
await page.setOfflineMode(true); await sleep(500);
await btn('Register new person');
await page.click('#dlgBody [name="noId"]'); await sleep(200);
await fill('FullName', 'Sara Offline'); await fill('Phone', '0598000000'); await fill('Address', 'Khan Younis');
e = await ok(); console.log('offline register err:', JSON.stringify(e)); await sleep(500);
await shot('12-offline-saved');
console.log('sync badge offline:', await page.$eval('#sync', x => x.textContent));
// reload while offline (needs service worker cache + local data)
await page.reload({ waitUntil: 'domcontentloaded' }).catch(x => console.log('reload err', x.message)); await sleep(3000);
const t1 = await txt(); console.log('after offline reload has Sara:', t1.includes('Sara Offline'), ' has Ahmad:', t1.includes('أحمد'));
await shot('13-offline-reload');
await page.setOfflineMode(false); await sleep(5000);
console.log('sync badge online:', await page.$eval('#sync', x => x.textContent));
// second user (staff) in a new incognito context sees the data from the server
const ctx = await browser.createBrowserContext(); const p2 = await ctx.newPage();
await p2.goto(B); await sleep(1200); await p2.evaluate(() => window.__testLogin('staff@test.com')); await sleep(3000);
const t2 = await p2.evaluate(() => document.body.innerText);
console.log('staff sees Sara:', t2.includes('Sara Offline'), ' staff sees incomplete list:', t2.includes('Incomplete records'));
await p2.screenshot({ path: '/tmp/shots/14-staff.png', fullPage: true });
// stranger denied
const ctx3 = await browser.createBrowserContext(); const p3 = await ctx3.newPage();
await p3.goto(B); await sleep(1200); await p3.evaluate(() => window.__testLogin('stranger@test.com')); await sleep(2500);
console.log('stranger denied:', (await p3.evaluate(() => document.body.innerText)).includes('Not allowed'));
console.log('ERRORS:', errs.join('\n') || 'none');
await browser.close();
