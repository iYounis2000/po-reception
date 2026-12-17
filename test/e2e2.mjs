import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage(); await page.setViewport({ width: 1280, height: 900 });
const errs = []; page.on('pageerror', e => errs.push(e.message));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const btn = async label => { await page.evaluate(l => { const x = [...document.querySelectorAll('button')].filter(b => b.offsetParent).find(e => e.textContent.trim() === l); if (!x) throw new Error('no button ' + l); x.click(); }, label); await sleep(400); };
const chip = async l => { await page.evaluate(l => [...document.querySelectorAll('#dlgBody .ch')].find(e => e.textContent.trim() === l).click(), l); await sleep(150); };
fs.rmSync('/tmp/dl', { recursive: true, force: true }); fs.mkdirSync('/tmp/dl');
const cdp = await page.createCDPSession(); await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: '/tmp/dl' });
await page.goto('http://localhost:5050/'); await sleep(1500);
await page.evaluate(() => window.__testLogin('admin@test.com')); await sleep(2500);
// today appointment for Ahmad → Arrived
await page.evaluate(() => document.querySelector('[data-view=find]').click()); await sleep(200);
await page.type('#q', '1234'); await sleep(300);
await page.evaluate(() => document.querySelector('a[data-act=open]').click()); await sleep(300);
// cancel next-week appt, add today one
await btn('Cancel'); await page.click('#dlgOk'); await sleep(300);
await btn('Appointment');
await page.$eval('#dlgBody [name=ApptDate]', (e) => { e.value = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Gaza'}).format(new Date()); e.dispatchEvent(new Event('change',{bubbles:true})); });
await chip('Delivery'); await chip('Morning'); await page.click('#dlgOk'); await sleep(400);
console.log('appt err:', await page.$eval('#dlgErr', x => x.textContent));
await page.evaluate(() => document.querySelector('[data-view=today]').click()); await sleep(300);
const exp = await page.evaluate(() => document.body.innerText.match(/Expected appointments\s*(\d+)/)[1]);
await btn('Arrived'); await sleep(300);
const t = await page.evaluate(() => document.body.innerText);
console.log('expected before:', exp, '| queue after arrived has Booked:', /Waiting queue\s*1/.test(t) || /Done today/.test(t), t.match(/Waiting queue\s*\d+/)[0], t.match(/Done today\s*\d+/)[0]);
// edit person → complete record
await page.evaluate(() => document.querySelector('a[data-act=open]').click()); await sleep(300);
await btn('Edit details');
await page.select('#dlgBody [name=AmputationLevel]', 'Below knee'); await sleep(150); await chip('Right'); await chip('Yes');
await page.select('#dlgBody [name=ReferralSource]', 'ICRC'); await sleep(150);
await page.click('#dlgOk'); await sleep(400); console.log('edit err:', await page.$eval('#dlgErr', x => x.textContent));
console.log('complete now:', !(await page.evaluate(() => document.body.innerText)).includes('Missing:'));
// exports
await page.evaluate(() => document.querySelector('[data-view=settings]').click()); await sleep(500);
await btn('Download all data (Excel)'); await sleep(2500);
await page.evaluate(() => document.querySelector('[data-view=reports]').click()); await sleep(300);
await btn('Show report'); await btn('Download report (Excel)'); await sleep(2500);
console.log('downloads:', fs.readdirSync('/tmp/dl'));
await page.screenshot({ path: '/tmp/shots/20-reports.png' });
console.log('errors:', errs.join('\n') || 'none');
await browser.close();
