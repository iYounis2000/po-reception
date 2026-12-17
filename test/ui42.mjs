import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--no-sandbox'] });
const p = await b.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
await p.setViewport({ width: 1280, height: 900 });
const shot = n => p.screenshot({ path: '/tmp/shots/' + n + '.png', fullPage: true });
const btn = async (l, scope = 'body') => { await p.evaluate((l, s) => { const x = [...document.querySelectorAll(s + ' button, ' + s + ' a')].filter(e => e.offsetParent).find(e => e.textContent.trim() === l || (e.dataset.act === 'nav' && e.textContent.trim().startsWith(l))); if (!x) throw new Error('no button ' + l); x.click(); }, l, scope); await sleep(350); };
const chip = async l => { await p.evaluate(l => { const x = [...document.querySelectorAll('#dlgBody .ch')].find(e => e.textContent.trim() === l); if (!x) throw new Error('no chip ' + l); x.click(); }, l); await sleep(150); };
const txt = () => p.evaluate(() => document.body.innerText);
const err = () => p.$eval('#dlgErr', x => x.textContent);
await p.goto('http://localhost:5077/'); await sleep(1200);
await p.evaluate(() => localStorage.clear()); await p.reload(); await sleep(1200);
await shot('01-today');
// New person from top bar → Add to waiting (default)
await btn('+ New person');
await p.type('#dlgBody [name=NationalID]', '123456782'); await p.type('#dlgBody [name=FullName]', 'Ahmad Saleh'); await p.type('#dlgBody [name=Phone]', '0599111222'); await p.type('#dlgBody [name=Address]', 'Gaza');
await p.evaluate(() => [...document.querySelectorAll('#dlgBody label.check')].find(l => l.textContent.trim() === 'Right leg').querySelector('input').click()); await sleep(300); await shot('02-register');
await p.click('#dlgOk'); await sleep(500); console.log('reg1 err', await err());
let t = await txt(); console.log('waiting has Ahmad:', /Waiting now\s*1/.test(t));
// Record from Waiting
await btn('Record'); await shot('03-record-empty');
await chip('P&O technician'); await chip('Muhammad'); await chip('Fitting');
await p.evaluate(() => [...document.querySelectorAll('#dlgBody .ch')].find(e => e.textContent.trim() === 'New prosthesis').click()); await sleep(200);
await chip('Temporary'); await shot('04-record-filled');
await p.click('#dlgOk'); await sleep(500); console.log('record err', await err());
t = await txt(); console.log('done today:', /Done today\s*1/.test(t));
// New visit → not found → register → starts visit
await btn('+ New visit'); await p.type('#vq', 'mariam'); await sleep(300); await shot('05-newvisit-none');
await btn('Register new person');
console.log('then default:', await p.evaluate(() => document.querySelector('#dlgBody input[name=then]:checked').value));
await p.click('#dlgBody [name=noId]'); await sleep(200);
await p.type('#dlgBody [name=FullName]', 'Mariam Khalil'); await p.type('#dlgBody [name=Phone]', '0599'); await p.type('#dlgBody [name=Address]', 'KH');
await p.click('#dlgOk'); await sleep(700); console.log('reg2 err', await err());
console.log('record form opened:', await p.evaluate(() => document.querySelector('#dlg').open && document.querySelector('#dlgTitle').textContent));
await chip('Physio'); await chip('Assessment'); await shot('06-record-assess');
await p.evaluate(() => { const s = document.querySelector('#dlgBody [name=Action]'); s.value = s.options[1].value; s.dispatchEvent(new Event('change', { bubbles: true })); }); await sleep(200);
await p.click('#dlgOk'); await sleep(500); console.log('record2 err', await err());
await p.evaluate(() => document.querySelector('#dlg').open && document.querySelector('#dlgCancel').click());
// New visit → found → Add to waiting
await btn('+ New visit'); await p.type('#vq', 'ahmad'); await sleep(300); await shot('07-newvisit-found');
await btn('Add to waiting'); t = await txt(); console.log('waiting again:', /Waiting now\s*1/.test(t));
// person page
await p.evaluate(() => [...document.querySelectorAll('a[data-act=open]')].find(a => a.textContent.includes('Ahmad')).click()); await sleep(400);
await p.evaluate(() => document.querySelector('details.menu').open = true); await sleep(100); await shot('08-person-menu');
await btn('Book appointment'); console.log('menu closed:', await p.evaluate(() => !document.querySelector('details.menu').open));
await chip('Fitting'); await p.click('#dlgOk'); await sleep(400); console.log('appt err', await err());
await btn('Devices'); await shot('09-person-devices'); await btn('All');
// global search → people
await p.type('#gq', 'mar'); await sleep(400); t = await txt(); console.log('people search:', t.includes('Mariam Khalil') && !t.match(/Ahmad Saleh\s+12345/), (await p.evaluate(() => document.activeElement.id)));
await shot('10-people');
await btn('Follow-up'); await shot('11-followup'); console.log('fu badge:', await p.$eval('#fuCount', e => e.hidden ? 'hidden' : e.textContent));
await btn('Reports'); await btn('Last month'); await shot('12-reports');
await p.evaluate(() => document.querySelector('.gear').click()); await sleep(300); await shot('13-settings');
// phone
await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
await btn('Today'); await shot('14-phone-today');
await p.evaluate(() => [...document.querySelectorAll('a[data-act=open]')].find(a => a.textContent.includes('Ahmad')).click()); await sleep(400); await shot('15-phone-person');
console.log('errors:', errs);
await b.close();
