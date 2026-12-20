import * as P from './logic.js';
import * as DB from './db.js';

const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const S = DB.store;
const lists = () => S.cfg.lists;
const st = { view: 'today', benId: null, q: '', branch: localStorage.getItem('po.branch') || '',
  rep: null, repF: null, hist: 'All', sub: {}, pf: { dateKind: 'reg' }, rf: {}, wf: {}, ns: {}, df: null, callDay: '',
  lim: { inc: 20, never: 20, ns: 20 } };

/* ───────────── Start ───────────── */
async function boot() {
  $('#ver').textContent = 'v' + P.APP_VERSION;
  if (!DB.init()) return screen('setup');
  screen('loading');
  await DB.finishWipe(() => toast('Finishing sign-out: please close the other tabs of this app.', true));
  let signedIn = false;
  DB.watchUser(async u => {
    if (DB.sync.leaving) return; // signing out here: DB.logout reloads the page when the data is removed
    if (!u) { DB.stop(); if (signedIn) return location.reload(); return screen('login'); } // signed out in another tab: forget what is in memory
    signedIn = true;
    let denied = false;
    DB.start(() => { if (denied) return; denied = true; screen('denied'); DB.dropLocalCopy(); });
    // online: let the server say first if this user may see the data; slow or no internet: open with the copy on this device
    if (navigator.onLine) await Promise.race([DB.access, new Promise(r => setTimeout(r, 3000))]);
    if (!denied) screen('app');
  });
  DB.onChange(() => { if ($('#app').hidden) return; render(); });
  DB.onSync(drawSync);
  window.addEventListener('online', () => { drawSync(DB.sync); DB.reconnect(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') DB.reconnect(); });
  $('#sync').addEventListener('click', () => { DB.reconnect(); toast('Trying to connect…'); });
  window.addEventListener('offline', () => drawSync(DB.sync));
  registerSW();
}
function screen(name) {
  ['setup', 'loading', 'login', 'denied', 'app'].forEach(n => { $('#' + n).hidden = n !== name; });
  $('#topbar').hidden = name !== 'app';
  $('#fab').hidden = name !== 'app';
  if (name === 'denied') {
    $('#deniedEmail').textContent = (DB.user() || {}).email || '';
    // try again by itself: the admin may add this email in a moment
    clearTimeout(screen.retry); screen.retry = setTimeout(() => location.reload(), 20000);
  }
  if (name === 'app') { fillBranch(); render(); }
}
document.addEventListener('click', e => {
  const a = e.target.closest('[data-act]');
  document.querySelectorAll('details.menu[open]').forEach(m => { if (!m.contains(e.target) || a) m.open = false; });
  if (!a) return;
  if (a.type !== 'checkbox') e.preventDefault();
  const fn = ACT[a.dataset.act];
  if (fn) run(() => fn(a.dataset, a));
});
async function run(fn) {
  try { await fn(); } catch (e) { toast(e instanceof P.UserError ? e.message : 'Error: ' + (e.message || e), true); if (!(e instanceof P.UserError)) console.error(e); }
}
function toast(msg, bad) {
  const t = $('#toast'); t.textContent = msg; t.className = 'toast show' + (bad ? ' bad' : '');
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.className = 'toast'; }, bad ? 6000 : 2500);
}
function drawSync(s) {
  const b = $('#sync');
  const online = navigator.onLine;
  if (s.error) { b.className = 'sync bad'; b.textContent = '⚠ ' + s.error; return; }
  if (!online) { b.className = 'sync off'; b.textContent = 'Offline · ' + (s.pending ? s.pending + ' save(s) waiting · ' : '') + 'you can keep working'; return; }
  if (s.pending) { b.className = 'sync wait'; b.textContent = 'Sending ' + s.pending + ' save(s)…'; return; }
  b.className = 'sync ok'; b.textContent = s.fromServer ? 'Online · all saved' : 'Connecting…';
}
function fillBranch() {
  const sel = $('#branch');
  sel.innerHTML = '<option value="">All</option>' + lists().Branch.map(b => `<option${b === st.branch ? ' selected' : ''}>${esc(b)}</option>`).join('');
}
$('#branch').addEventListener('change', e => { st.branch = e.target.value; localStorage.setItem('po.branch', st.branch); render(); });

/* ───────────── Views ───────────── */
function go(view, extra) { if (view === 'ben' && st.view !== 'ben') st.prev = st.view; Object.assign(st, { view }, extra || {}); render(); window.scrollTo(0, 0); }
const branchName = () => st.branch || 'All branches';
/** Things to chase (Follow-up tab). Small data, so it is worked out on each screen draw. */
function followUp() {
  const t = P.today();
  const inBr = id => !st.branch || (S.bens.get(id) || {}).Branch === st.branch;
  const refs = P.pendingReferrals(S).filter(r => inBr(r.NationalID));
  const incomplete = P.todayView(S, st.branch).incomplete;
  const latestAppt = {};
  P.rows(S, 'appts').forEach(a => { if (a.Status !== 'Cancelled' && (!latestAppt[a.NationalID] || a.ApptDate > latestAppt[a.NationalID].ApptDate)) latestAppt[a.NationalID] = a; });
  // missed in the last 30 days, and not booked again since
  const missed = P.rows(S, 'appts').filter(a => a.Status === 'No-show' && P.daysBetween(a.ApptDate, t) <= 30 && latestAppt[a.NationalID] === a && (!st.branch || a.Branch === st.branch))
    .map(a => Object.assign({}, a, { FullName: benName(a.NationalID), Phone: (S.bens.get(a.NationalID) || {}).Phone || '' }))
    .sort((a, b) => String(b.ApptDate).localeCompare(String(a.ApptDate)));
  const sum = P.statusSummary(S);
  const notSeen = sum.rows.filter(r => r.Flag && (!st.branch || r.Branch === st.branch))
    .sort((a, b) => (Number(b.DaysSinceLastVisit) || 0) - (Number(a.DaysSinceLastVisit) || 0));
  const coming = P.rows(S, 'appts').filter(a => a.Status === 'Scheduled' && a.ApptDate > t && a.ApptDate <= P.addDays(t, 7) && (!st.branch || a.Branch === st.branch))
    .sort((a, b) => (a.ApptDate + a.ApptSlot).localeCompare(b.ApptDate + b.ApptSlot))
    .map(a => Object.assign({}, a, { FullName: benName(a.NationalID) }));
  const never = P.neverAssessed(S).filter(b => !st.branch || b.Branch === st.branch).sort((a, b) => String(b.RegDate).localeCompare(String(a.RegDate)));
  return { refs, incomplete, missed, notSeen, coming, never, sum, total: refs.length + incomplete.length + missed.length };
}
function render() {
  if (!DB.sync.loaded) return;
  document.querySelectorAll('#nav [data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === st.view || (st.view === 'ben' && b.dataset.view === 'people')));
  $('.gear').classList.toggle('on', st.view === 'settings');
  // No-show: days passed without arrival (once per day per device). Only when appointments and visits are up to date:
  // an old copy could write No-show over an appointment that another device checked in or moved.
  const t = P.today();
  if (localStorage.getItem('po.noshow') !== t && DB.isFresh('appts', 'visits')) { localStorage.setItem('po.noshow', t); const w = P.noShowWrites(S); if (w.length) DB.save(w, 'No-show', w.length + ' appointment(s)'); }
  // settings saved by an older version: add the v4.3 lists once (third branch, device work types …)
  // (only with the settings that are on the server: never upgrade the built-in defaults)
  if (DB.isFresh('config') && !render.up) { const up = P.upgradeConfig(S.cfg); render.up = true; if (up) { DB.saveConfig(up); fillBranch(); } }
  st.fu = followUp();
  const fc = $('#fuCount'); fc.hidden = !st.fu.total; fc.textContent = st.fu.total;
  const html = (VIEWS[st.view] || VIEWS.today)();
  const main = $('#main'), q0 = main.querySelector('#q'), same = main.dataset.view === st.view;
  main.dataset.view = st.view;
  if (same && st.view === 'settings' && boxes().some(b => dirty(b) || b === document.activeElement)) return refreshSettings(html);
  if (same && q0 && q0 === document.activeElement) return drawAround(q0, html);
  main.innerHTML = html;
  if (st.view === 'people' && document.activeElement !== $('#gq')) { const q = $('#q'); if (q && !('ontouchstart' in window)) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }
}
/** Redraw everything except the search box someone is typing in: a new box would close the phone's keyboard and lose the letter being typed. */
function drawAround(box, html) {
  const t = document.createElement('template'); t.innerHTML = html;
  const twin = t.content.querySelector('#q'), all = [...t.content.childNodes], at = all.indexOf(twin);
  [...box.parentNode.childNodes].forEach(n => { if (n !== box) n.remove(); });
  box.before(...all.slice(0, at)); box.after(...all.slice(at + 1));
}
/* Settings: a change from another device redraws the screen. Boxes with typing that is not saved yet are left alone. */
const boxes = () => [...$('#main').querySelectorAll('textarea, input, select')];
const boxKey = b => b.id || b.dataset.list;
const dirty = b => b.tagName === 'SELECT' ? b.selectedIndex !== Math.max(0, [...b.options].findIndex(o => o.defaultSelected)) : b.value !== b.defaultValue;
function refreshSettings(html) {
  const t = document.createElement('template'); t.innerHTML = html;
  const fresh = new Map([...t.content.querySelectorAll('textarea, input, select')].map(b => [boxKey(b), b]));
  boxes().forEach(b => { if (b.id !== 'emailsTxt' && !dirty(b) && b !== document.activeElement && fresh.has(boxKey(b))) b.replaceWith(fresh.get(boxKey(b))); });
}
const staffText = () => (S.cfg.staff || []).map(s => s.name + ' | ' + s.role).join('\n');
const typesText = () => lists().SessionTypes.map(t => t + ' | ' + (S.cfg.deptMap[t] || '')).join('\n');
const listText = k => (lists()[k] || []).join('\n');
/** The text to save from a Settings box. Not typed in: what is saved now. If someone else changed it meanwhile: a message first; pressing Save again keeps yours. */
function boxText(b, now, name) {
  if (!dirty(b)) return now;
  if (b.defaultValue.trim() !== now.trim() && b.dataset.known !== now) {
    b.dataset.known = now;
    throw new P.UserError(name + ': someone else changed this while you were typing. It is now: ' + (now.split('\n').join('; ') || '(empty)') + '. Press Save again to keep yours, or open another tab and come back to see theirs.');
  }
  return b.value;
}
/** Save settings, then show the saved values in these boxes (typing in other boxes stays). */
function saveSet(part, bs) {
  DB.saveConfig(part);
  bs.forEach(b => { if (b.tagName === 'SELECT') [...b.options].forEach(o => { o.defaultSelected = o.selected; }); else b.defaultValue = b.value; });
  if (document.activeElement) document.activeElement.blur();
  render();
}
const table = (heads, rowsHtml, empty) => rowsHtml.length
  ? `<div class="tw"><table><thead><tr>${heads.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${rowsHtml.join('')}</tbody></table></div>`
  : `<p class="muted">${esc(empty || 'Nothing here.')}</p>`;
const nameLink = (id, name) => `<a href="#" data-act="open" data-id="${esc(id)}" dir="auto">${esc(name || id)}</a>`;
const LABEL = { Gender: 'Gender', DateOfBirth: 'Date of birth', Limbs: 'Limbs (which limb and level)', ReferralSource: 'Referral source', GeneralAssessmentInSurveyCTO: 'SurveyCTO general assessment' };
const miss = a => a.map(x => LABEL[x] || x).join(', ');
const chip = (t, cls) => t ? `<span class="chip ${cls || ''}">${esc(t)}</span>` : '';

const VIEWS = {
  today() {
    const d = P.todayView(S, st.branch);
    const day = new Date(d.today + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
    const n = (k, l, act) => `<${act ? 'a href="#" ' + act : 'div'} class="card"><b>${k}</b><span>${l}</span></${act ? 'a' : 'div'}>`;
    // a visit stays open until its outcome is chosen after the session
    const all = d.queue.concat(d.done).sort((a, b) => String(a.CreatedAt).localeCompare(String(b.CreatedAt)));
    const open = all.filter(r => !r.VisitOutcome), fin = all.filter(r => r.VisitOutcome);
    const calls = P.callsFor(S, P.addDays(d.today, 1)).filter(a => !st.branch || a.Branch === st.branch);
    const toCall = calls.filter(a => !a.CalledAt).length;
    return `<div class="row between head"><div><h2>Today · ${esc(branchName())} · ${esc(day)}</h2>
      <p class="muted small">Someone came in? Press <b>+ New visit</b> (or <b>+ New person</b> for a quick register). Their visit stays open until you choose the outcome after the session.</p></div>
      <div class="cards">${n(open.length, 'Open visits')}${n(d.expected.length, 'Still expected')}${n(fin.length, 'Finished today')}${n(toCall, 'To call for tomorrow', 'data-act="nav" data-view="followup" data-sub="calls"')}</div></div>
    <section><h3>Today's open visits <span class="n">${open.length}</span> <span class="muted small">Record what was done, then Finish with the outcome</span></h3>
    ${table(['Arrived', 'Name', 'Came for', 'Done so far', ''], open.map(r => `<tr><td>${esc(r.Arrived)}</td><td>${nameLink(r.NationalID, r.FullName)} ${neverChip(r.NationalID)}</td>
      <td>${r.Booked === 'Booked' ? chip('Appointment' + (S.appts.get(r.LinkedApptID) ? ' · ' + S.appts.get(r.LinkedApptID).Purpose : ''), 'blue') : chip('Walk-in')}</td><td class="small">${esc(r.Did || '—')}</td>
      <td class="acts"><button data-act="tick" data-id="${r.VisitID}">Record</button> <button class="primary" data-act="finish" data-id="${r.VisitID}">Finish</button>${r.Did ? '' : ` <button class="link" data-act="void" data-k="visits" data-id="${r.VisitID}" title="Remove this arrival (added by mistake)">remove</button>`}</td></tr>`), 'No open visits.')}</section>
    <section><h3>Expected today <span class="n">${d.expected.length}</span> <span class="muted small">Check in opens their visit</span></h3>
    ${table(['Time', 'Name', 'Phone', 'Purpose', ''], d.expected.map(r => `<tr><td>${esc(r.ApptSlot)}</td><td>${nameLink(r.NationalID, r.FullName)}</td><td>${esc(r.Phone)}</td><td>${esc(r.Purpose)}</td>
      <td class="acts"><button class="primary" data-act="arrived" data-id="${r.ApptID}">Check in</button> <button data-act="editAppt" data-id="${r.ApptID}">Edit</button> <button data-act="cancelAppt" data-id="${r.ApptID}">Cancel</button></td></tr>`), 'No more appointments today.')}</section>
    <section><h3>Finished today <span class="n">${fin.length}</span></h3>
    ${table(['Arrived', 'Name', 'What was done', 'Outcome', 'Staff', ''], fin.map(r => `<tr><td>${esc(r.Arrived)}</td><td>${nameLink(r.NationalID, r.FullName)}</td><td class="small">${esc(r.Did || '—')}</td><td>${chip(r.VisitOutcome, 'blue')}</td><td class="small">${esc(r.StaffNames)}</td>
      <td class="acts"><button data-act="tick" data-id="${r.VisitID}">Add more</button></td></tr>`), 'Nothing finished yet.')}</section>`;
  },

  people() {
    const s = st.fu.sum, f = st.pf;
    const q = st.q.trim();
    const hit = q.length >= 2 ? new Set(P.search(S, q).map(b => b.NationalID)) : null;
    const base = s.rows.filter(r => !st.branch || r.Branch === st.branch);
    const counts = {}; base.forEach(r => { counts[r.CurrentStatus || 'Registered'] = (counts[r.CurrentStatus || 'Registered'] || 0) + 1; });
    const bOf = id => S.bens.get(id) || {};
    const limbsBy = id => P.limbsOf(bOf(id));
    const dateOf = r => f.dateKind === 'visit' ? r.LastVisitDate : bOf(r.NationalID).RegDate;
    const list = base.filter(r => (!hit || hit.has(r.NationalID))
      && (!f.status || (f.status === '_flag' ? r.Flag : f.status === '_never' ? !P.hasAssessment(S, r.NationalID) : (r.CurrentStatus || 'Registered') === f.status))
      && (!f.cause || limbsBy(r.NationalID).some(l => l.Cause === f.cause))
      && (!f.limb || (f.limb === '_bi' ? ['Both legs', 'Both arms'].includes(P.limbGroup(limbsBy(r.NationalID))) || limbsBy(r.NationalID).length > 2 : limbsBy(r.NationalID).some(l => l.Limb === f.limb)))
      && (!f.from || String(dateOf(r) || '') >= f.from) && (!f.to || (dateOf(r) && String(dateOf(r)) <= f.to)))
      .sort((a, b) => hit ? 0 : String(b.LastVisitDate || b.RegDate || '').localeCompare(String(a.LastVisitDate || a.RegDate || '')));
    st.peopleList = list;
    const never = new Set(P.neverAssessed(S).map(b => b.NationalID));
    const statusOpts = [['', 'All (' + base.length + ')']].concat(Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, n]) => [k, k + ' (' + n + ')']),
      [['_flag', 'Not seen for ' + S.cfg.settings.FlagDays + '+ days (' + base.filter(r => r.Flag).length + ')'], ['_never', 'Never had a P&O assessment (' + base.filter(r => never.has(r.NationalID)).length + ')']]);
    const any = f.status || f.cause || f.limb || f.from || f.to || st.branch;
    return `<div class="row between head"><h2>People · ${esc(branchName())}</h2><div class="row"><button data-act="xlPeople">Excel</button><button data-act="register">+ New person</button></div></div>
    <input id="q" class="big wide" placeholder="Search: name, National ID or phone" value="${esc(st.q)}" autocomplete="off" dir="auto">
    <div class="frow" data-f="pf">
      ${fsel('branch', 'Branch', [['', 'All']].concat(lists().Branch.map(x => [x, x])), st.branch)}
      ${fsel('status', 'Status', statusOpts, f.status)}
      ${fsel('cause', 'Cause of injury', [['', 'All']].concat(lists().Cause.map(x => [x, x])), f.cause)}
      ${fsel('limb', 'Limb', [['', 'All'], ['_bi', 'Bilateral / more than one']].concat(lists().Limb.map(x => [x, x])), f.limb)}
      ${fsel('dateKind', 'Date', [['reg', 'Registered'], ['visit', 'Last visit']], f.dateKind)}
      <label>From<input type="date" data-k="from" value="${esc(f.from)}"></label><label>To<input type="date" data-k="to" value="${esc(f.to)}"></label>
      ${any ? '<button data-act="clearF" data-f="pf">Clear</button>' : ''}</div>
    <section><h3>${list.length} ${list.length === 1 ? 'person' : 'people'}${q.length === 1 ? ' <span class="muted small">(type at least 2 letters or digits to search)</span>' : ''}</h3>
    ${table(['Name', 'National ID', 'Phone', 'Status', 'Last visit', 'Limbs', ''], list.slice(0, 300).map(r => { const b = bOf(r.NationalID); return `<tr><td>${nameLink(r.NationalID, r.FullName)}</td>
      <td>${esc(r.NationalID)} ${P.isTempId(r.NationalID) ? chip('temporary ID', 'warn') : ''}</td><td>${esc(b.Phone)}</td>
      <td>${chip(r.CurrentStatus || 'Registered', r.Active === 'Yes' ? 'green' : '')} ${b.RecordStatus !== 'Complete' ? chip('incomplete', 'warn') : ''} ${never.has(r.NationalID) ? chip('no P&O assessment', 'bad') : ''}</td>
      <td>${esc(r.LastVisitDate || '—')} ${r.Flag ? chip(r.DaysSinceLastVisit + ' days', 'warn') : ''}</td><td class="small">${esc(r.Limbs)}</td>
      <td class="acts"><button class="primary" data-act="walkin" data-id="${esc(r.NationalID)}">Start visit</button></td></tr>`; }),
      q.length >= 2 ? 'Nobody found. Check the spelling, or press + New person.' : 'Nobody here.')}
    ${list.length > 300 ? '<p class="muted small">Showing the first 300. Search or filter to narrow the list (Excel has them all).</p>' : ''}</section>`;
  },

  followup() {
    const tabs = subTabs('followup', [['chase', 'To follow up'], ['calls', "Tomorrow's calls"]]);
    if (sub('followup') === 'calls') return tabs + callsView();
    const f = st.fu, ns = st.ns;
    const box = (title, n, note, inner) => `<section><h3>${title} <span class="n">${n}</span></h3><p class="muted small">${note}</p>${inner}</section>`;
    const notSeen = f.notSeen.filter(r => !ns.days || Number(r.DaysSinceLastVisit) >= Number(ns.days));
    const more = (list, key) => list.length > st.lim[key] ? `<button class="link" data-act="more" data-k="${key}">Show more (${list.length - st.lim[key]} more)</button>` : '';
    return `${tabs}<h2>Follow-up · ${esc(branchName())}</h2><p class="muted">Everything that needs a call or a fix. The number on the tab is the total.</p>
    <div class="two">
    ${box('Pending referrals', f.refs.length, 'Oldest first. <a href="#" data-act="nav" data-view="records" data-sub="refs">All referrals →</a>', table(['Days waiting', 'Name', 'Direction', 'Organization', ''], f.refs.map(r => `<tr><td><b>${r.DaysWaiting}</b></td><td>${nameLink(r.NationalID, r.FullName)}</td><td>${esc(r.Direction)}</td><td>${esc(r.Organization)}</td>
      <td class="acts"><button class="primary" data-act="refOutcome" data-id="${r.RefID}">Set outcome</button></td></tr>`), 'No pending referrals.'))}
    ${box('Missing information', f.incomplete.length, 'Registered quickly, details still needed. <b>Complete</b> asks only what is missing.', table(['Registered', 'Name', 'Missing', ''], f.incomplete.slice(0, st.lim.inc).map(r => `<tr><td>${esc(r.RegDate)}</td><td>${nameLink(r.NationalID, r.FullName)} ${r.temp ? chip('temporary ID', 'warn') : ''}</td><td class="small">${esc(miss(r.missing))}</td>
      <td class="acts"><button class="primary" data-act="complete" data-id="${esc(r.NationalID)}">Complete</button></td></tr>`), 'All records complete.') + more(f.incomplete, 'inc'))}
    ${box('Never had a P&O assessment', f.never.length, 'Everyone should see P&O at least once. Book an assessment.', table(['Registered', 'Name', 'Phone', ''], f.never.slice(0, st.lim.never).map(b => `<tr><td>${esc(b.RegDate)}</td><td>${nameLink(b.NationalID, b.FullName)}</td><td>${esc(b.Phone)}</td>
      <td class="acts"><button data-act="appt" data-id="${esc(b.NationalID)}" data-purpose="Assessment">Book assessment</button></td></tr>`), 'Everyone has had a P&O assessment.') + more(f.never, 'never'))}
    ${box('Missed appointments', f.missed.length, 'Did not come in the last 30 days and not booked again. Call and book again.', table(['Was due', 'Name', 'Phone', 'Purpose', ''], f.missed.map(a => `<tr><td>${esc(a.ApptDate)}</td><td>${nameLink(a.NationalID, a.FullName)}</td><td>${esc(a.Phone)}</td><td>${esc(a.Purpose)}</td>
      <td class="acts"><button class="primary" data-act="appt" data-id="${esc(a.NationalID)}">Book again</button></td></tr>`), 'No missed appointments.'))}
    </div>
    <section><div class="row between"><h3>Not seen for a long time <span class="n">${notSeen.length}</span></h3>
      <div class="frow" data-f="ns">${fsel('branch', 'Branch', [['', 'All']].concat(lists().Branch.map(x => [x, x])), st.branch)}
      ${fsel('days', 'Last visit', [['', 'More than ' + S.cfg.settings.FlagDays + ' days ago']].concat([60, 90, 180, 365].filter(x => x > Number(S.cfg.settings.FlagDays)).map(x => [String(x), 'More than ' + x + ' days ago'])), ns.days)}</div></div>
      <p class="muted small">Active people only (discharged, referred out and out of criteria are left out). Longest first.</p>
      ${table(['Last visit', 'Name', 'Status', 'Phone', ''], notSeen.slice(0, st.lim.ns).map(r => `<tr><td>${esc(r.LastVisitDate || 'never')} <span class="muted small">(${esc(r.DaysSinceLastVisit)} days)</span></td><td>${nameLink(r.NationalID, r.FullName)}</td><td>${chip(r.CurrentStatus)}</td><td>${esc((S.bens.get(r.NationalID) || {}).Phone)}</td>
        <td class="acts"><button data-act="appt" data-id="${esc(r.NationalID)}">Book</button> <button class="link" data-act="close" data-id="${esc(r.NationalID)}">discharge</button></td></tr>`), 'Nobody.')}
      ${more(notSeen, 'ns')}</section>
    <section><h3>Coming appointments <span class="n">${f.coming.length}</span></h3><p class="muted small">Next 7 days.</p>${table(['Date', 'Time', 'Name', 'Purpose', ''], f.coming.map(a => `<tr><td>${esc(a.ApptDate)}</td><td>${esc(a.ApptSlot)}</td><td>${nameLink(a.NationalID, a.FullName)}</td><td>${esc(a.Purpose)}</td>
      <td class="acts"><button data-act="editAppt" data-id="${a.ApptID}">Edit</button> <button data-act="cancelAppt" data-id="${a.ApptID}">Cancel</button></td></tr>`), 'No appointments in the next 7 days.')}</section>`;
  },

  records() {
    const tabs = subTabs('records', [['refs', 'Referrals'], ['work', 'Device work']]);
    return tabs + (sub('records') === 'work' ? workView() : refsView());
  },

  ben() {
    let d;
    try { d = P.benView(S, st.benId); } catch (e) { return `<p>Person not found.</p>`; }
    const b = d.ben, s = d.status, id = b.NationalID;
    const live = r => P.isLive(r) && r.Status !== 'Cancelled';
    const info = [['Phone', [b.Phone, b.Phone2].filter(Boolean).join(' / ')], ['Address', b.Address], ['Branch', b.Branch + (b.Governorate ? ' · ' + b.Governorate : '')], ['Registered', b.RegDate],
      ['Gender', b.Gender], ['Date of birth', b.DateOfBirth || (b.BirthYear ? b.BirthYear + ' (year only)' : '')], ['Age now', b.AgeNow === '' ? '' : b.AgeNow + ' (' + b.AgeGroupNow + ')'],
      ['Referral source', b.ReferralSource], ['SurveyCTO general assessment', b.GeneralAssessmentInSurveyCTO], ['Notes', b.Notes]];
    const cases = P.casesOf(S, id);
    const next = d.appointments.filter(a => a.Status === 'Scheduled' && a.ApptDate >= P.today()).sort((x, y) => (x.ApptDate + x.ApptSlot).localeCompare(y.ApptDate + y.ApptSlot))[0];
    // one history list, newest first
    const H = [];
    const add = (kind, k, r, date, text, by, extra) => H.push({ kind, k, r, date: date || '', at: r.CreatedAt || '', text, by, extra: extra || '' });
    d.visits.forEach(r => add('Visits', 'visits', r, r.VisitDate, (r.SessionTypes || '(nothing ticked yet)') + (r.MHPSSFormat ? ' · MHPSS ' + r.MHPSSFormat : '') + (r.VisitOutcome ? ' → ' + r.VisitOutcome : ''), [r.StaffNames, r.Phase, r.Donor && 'Donor ' + r.Donor, r.LinkedApptID ? 'Booked' : 'Walk-in'].filter(Boolean).join(' · ')));
    d.deviceWork.forEach(r => add('Devices', 'work', r, r.WorkDate, [r.Limb && [r.Limb, r.LimbLevel].filter(Boolean).join(' '), r.WorkType, P.phaseOfType(r.WorkType) ? '' : r.Phase].filter(Boolean).join(' · '), [r.DoneBy && 'by ' + r.DoneBy, r.Received, r.DeviceSource, r.Components, r.Donor && 'Donor ' + r.Donor, r.CertificateArchived ? 'certificate archived' : ''].filter(Boolean).join(' · ')));
    d.assessments.forEach(r => add('Assessments', 'assess', r, r.AssessDate, [r.AssessNo ? '#' + r.AssessNo : '', r.AssessOutcome, r.Action].filter(Boolean).join(' · '), [r.Diagnosis && 'Diagnosis: ' + r.Diagnosis, r.AssessedBy, r.Physio && 'Physio ' + r.Physio, [r.SurgerySinceLast === 'Yes' ? 'surgery' : '', r.SurgeryType, r.SurgeryLimbs, r.SurgeryDate].filter(Boolean).join(' '), r.CurrentAmputationLevel].filter(Boolean).join(' · ')));
    d.appointments.forEach(r => add('Appointments', null, r, r.ApptDate, [r.ApptSlot, r.Purpose].filter(Boolean).join(' · '), r.Status, r.Status === 'Scheduled' ? `<button data-act="editAppt" data-id="${r.ApptID}">Edit</button> <button data-act="cancelAppt" data-id="${r.ApptID}">Cancel</button>` : ''));
    d.referrals.forEach(r => add('Referrals', 'refs', r, r.RefDate, [r.Direction, r.Organization, r.Outcome].filter(Boolean).join(' · '), r.FocalPoint, r.Outcome === 'Pending' && P.isLive(r) ? `<button data-act="refOutcome" data-id="${r.RefID}">Set outcome</button>` : ''));
    d.documents.forEach(r => add('Documents', 'docs', r, r.DocDate, `<a href="${esc(r.FileURL)}" target="_blank" rel="noopener">${esc(r.FileName || r.DocType || 'Open')}</a>`, r.DocType, '', true));
    d.closures.forEach(r => add('Discharged', 'closures', r, r.ClosureDate, 'Discharged · ' + (r.Reason || ''), [cases.length > 1 ? 'end of case ' + P.caseNoOn(S, id, r.ClosureDate) : '', r.Notes].filter(Boolean).join(' · ')));
    H.sort((x, y) => (y.date + y.at).localeCompare(x.date + x.at));
    const kinds = ['All', 'Visits', 'Devices', 'Assessments', 'Appointments', 'Referrals', 'Documents'];
    const KC = { Visits: 'green', Devices: 'blue', Assessments: 'warn', Appointments: 'blue', Referrals: '', Documents: '', Discharged: 'bad' };
    const one = { Visits: 'Visit', Devices: 'Device', Assessments: 'Assessment', Appointments: 'Appointment', Referrals: 'Referral', Documents: 'Document', Discharged: 'Discharged' };
    const EDIT = { Visits: ['editVisit', 'VisitID'], Devices: ['editWork', 'WorkID'], Assessments: ['editAssess', 'AssessID'], Referrals: ['refEdit', 'RefID'], Documents: ['editDoc', 'DocID'], Discharged: ['editClosure', 'ClosureID'] };
    const editBtn = h => {
      if (h.kind === 'Appointments') return h.r.Status !== 'Scheduled' && h.r.Status !== 'Voided' ? `<button data-act="editPastAppt" data-id="${h.r.ApptID}">Edit</button>` : '';
      const e = EDIT[h.kind]; return e && P.isLive(h.r) ? `<button data-act="${e[0]}" data-id="${h.r[e[1]]}">Edit</button>` : '';
    };
    const shown = H.filter(h => st.hist === 'All' || h.kind === st.hist);
    const row = h => `<div class="ev${live(h.r) ? '' : ' voided'}"><div class="evd">${esc(h.date)}</div>
      <div class="evb"><div>${chip(one[h.kind], KC[h.kind])} <b>${h.kind === 'Documents' ? h.text : esc(h.text)}</b> ${live(h.r) ? '' : chip(h.r.Status === 'Cancelled' ? 'cancelled' : 'voided', 'bad')}</div>${h.by ? `<span class="muted small">${esc(h.by)}</span>` : ''}</div>
      <div class="eva">${h.extra}${editBtn(h)}${h.k && P.isLive(h.r) ? ` <button class="link" data-act="void" data-k="${h.k}" data-id="${h.r[P.EVENTS[h.k].id]}" title="Entered by mistake? Void it">void</button>` : ''}${h.k && !P.isLive(h.r) ? ` <button data-act="restore" data-k="${h.k}" data-id="${h.r[P.EVENTS[h.k].id]}">Undo void</button>` : ''}</div></div>`;
    return `<div class="row between head"><div><a href="#" data-act="back" class="small">← Back</a><h2><span dir="auto">${esc(b.FullName)}</span></h2>
      <div class="muted">ID ${esc(id)} ${P.isTempId(id) ? chip('temporary ID', 'warn') : ''} · ${chip(s.CurrentStatus || 'Registered')} ${s.Active === 'Yes' ? chip('active', 'green') : chip('not active')} ${b.AgeGroupNow ? chip(b.AgeGroupNow, 'blue') : ''} ${s.Flag ? chip(s.Flag, 'warn') : ''}
      · last visit ${esc(s.LastVisitDate || '—')}${cases.length > 1 || s.CurrentStatus === 'Discharged' ? ' · case ' + s.CaseNo + (cases.length > 1 ? ' of ' + cases.length : '') : ''} ${neverChip(id)}</div></div>
      <div class="row acts-top">
        <button class="primary" data-act="walkin" data-id="${esc(id)}">Start visit</button>
        <button data-act="appt" data-id="${esc(id)}">Book appointment</button>
        <details class="menu"><summary>More ▾</summary><div class="menu-list">
          <button data-act="ref" data-id="${esc(id)}">Add referral</button>
          <button data-act="doc" data-id="${esc(id)}">Add document (Drive link)</button>
          <button data-act="work" data-id="${esc(id)}">Device work without a visit</button>
          <button data-act="editBen" data-id="${esc(id)}">Edit details and limbs</button>
          <hr>
          <button class="danger" data-act="fixId" data-id="${esc(id)}">Correct National ID</button>
          <button class="danger" data-act="close" data-id="${esc(id)}">Discharge</button>
        </div></details>
      </div></div>
    ${b.missing.length ? `<div class="note warn">Missing: ${esc(miss(b.missing))}. <a href="#" data-act="editBen" data-id="${esc(id)}">Complete now</a></div>` : ''}
    ${s.LatestDiagnosis ? `<div class="note"><span class="muted small">Latest diagnosis</span><br><b dir="auto" class="pre">${esc(s.LatestDiagnosis)}</b></div>` : ''}
    ${s.CurrentStatus === 'Discharged' ? `<div class="note warn">Discharged. If they come back (repair, maintenance, new prosthesis), just start a visit: it opens case ${cases.length + 1}. Earlier cases stay in the history.</div>` : ''}
    ${next ? `<div class="note blue">Next appointment: <b>${esc(next.ApptDate)}${next.ApptSlot ? ', ' + esc(next.ApptSlot) : ''} · ${esc(next.Purpose)}</b></div>` : ''}
    <div class="split"><div class="side">
      <section><h3>Limbs <span class="n">${d.limbs.length}</span> <span class="muted small">${esc(P.limbGroup(d.limbs))}</span></h3>
      ${d.limbs.length ? d.limbs.map(l => `<div class="limb"><div class="row between"><b>${esc(l.Limb)}</b>${chip(l.Cause || 'cause not set', l.Cause ? '' : 'warn')}</div>
        <div>${l.LevelChangedOn ? `<b>${esc(l.LevelNow)}</b> <span class="muted small">since ${esc(l.LevelChangedOn)} (was ${esc(l.Level)})</span>` : esc(l.LevelNow || l.Level || 'Level not set')}</div>
        <div class="muted small" dir="auto">${esc([l.CauseDetail, l.AmputationDate, l.HospitalName].filter(Boolean).join(' · '))}</div></div>`).join('')
        : `<p class="muted">No limbs recorded yet. <a href="#" data-act="editBen" data-id="${esc(id)}">Add them</a></p>`}</section>
      ${cases.length > 1 ? `<section><h3>Cases <span class="n">${cases.length}</span></h3>${cases.map(c => `<div class="small">Case ${c.no}: ${esc(c.from || '—')} → ${esc(c.to || 'open now')}</div>`).join('')}</section>` : ''}
      <section><div class="row between"><h3>Details</h3><a href="#" data-act="editBen" data-id="${esc(id)}" class="small">Edit</a></div>
      <div class="kv">${info.filter(([, v]) => v).map(([k, v]) => `<div><span class="muted small">${esc(k)}</span><br><b dir="auto">${esc(v)}</b></div>`).join('')}</div></section>
    </div><div class="maincol">
      <section><h3>History</h3>
      <div class="pills">${kinds.map(k => `<a href="#" class="pill${st.hist === k ? ' on' : ''}" data-act="hist" data-v="${k}">${k}</a>`).join('')}</div>
      ${shown.length ? shown.map(row).join('') : '<p class="muted">Nothing here yet.</p>'}</section>
    </div></div>`;
  },

  reports() {
    const tabs = subTabs('reports', [['dash', 'Dashboard'], ['detail', 'Detailed report']]);
    if (sub('reports') === 'dash') return tabs + dashView();
    return tabs + VIEWS.detail();
  },
  detail() {
    const f = st.repF || { from: P.today().slice(0, 8) + '01', to: P.today(), branch: st.branch };
    const opt = (name, list, label) => `<label>${label}<select name="${name}"><option value="">All</option>${list.map(x => `<option${f[name] === x ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></label>`;
    const t = P.today(), m0 = t.slice(0, 8) + '01', pm = P.addDays(m0, -1);
    const rng = (l, a, b) => `<button data-act="repRange" data-from="${a}" data-to="${b}"${f.from === a && f.to === b ? ' class="on"' : ''}>${l}</button>`;
    return `<h2>Detailed report</h2>
    <div class="row wrap">${rng('This month', m0, t)}${rng('Last month', pm.slice(0, 8) + '01', pm)}${rng('This year', t.slice(0, 5) + '01-01', t)}</div>
    <form id="repForm" class="row wrap filters">
      <label>From<input type="date" name="from" value="${esc(f.from)}"></label><label>To<input type="date" name="to" value="${esc(f.to)}"></label>
      ${opt('branch', lists().Branch, 'Branch')}${opt('phase', lists().Phase, 'Prosthesis type')}${opt('donor', lists().Donor, 'Donor')}
      ${opt('gender', lists().Gender, 'Gender')}${opt('ageGroup', ['Child', 'Adult'], 'Child / Adult')}
      <button class="primary" data-act="runReport">Show report</button>
      ${st.rep ? '<button data-act="exportReport">Download report (Excel)</button>' : ''}
    </form>
    ${st.rep ? `<p class="muted">${esc(st.rep.from)} to ${esc(st.rep.to)}</p><div class="repgrid">${st.rep.sections.map(s => `<section class="rep"><h3>${esc(s.title)}</h3>
      ${s.rows.length ? `<table>${s.rows.map(r => `<tr><td>${esc(r[0])}</td><td class="num">${esc(r[1])}</td></tr>`).join('')}</table>` : '<p class="muted">None</p>'}
      ${s.note ? `<p class="muted small">${esc(s.note)}</p>` : ''}</section>`).join('')}</div>` : ''}`;
  },

  settings() {
    const L = lists();
    const editable = ['VisitOutcome', 'Cause', 'WorkType', 'Branch', 'Governorate', 'Donor', 'Phase', 'Components', 'Limb', 'LegLevel', 'ArmLevel', 'ReferralSource', 'RefOrganization', 'RefOutcome', 'ApptPurpose', 'ApptSlot', 'DeviceSource',
      'AssessAction', 'AssessOutcome', 'SurgeryType', 'ClosureReason', 'DocType', 'MHPSSFormat', 'Roles', 'Center'];
    const NAMES = { VisitOutcome: 'Visit outcome', Cause: 'Cause of injury', WorkType: 'Device work type', Governorate: 'Governorate (In the field)', Phase: 'Prosthesis type', LegLevel: 'Leg level', ArmLevel: 'Arm level',
      ReferralSource: 'Referral source', RefOrganization: 'Referral organization', RefOutcome: 'Referral outcome', ApptPurpose: 'Appointment purpose', ApptSlot: 'Appointment time', DeviceSource: 'Device source',
      AssessAction: 'Assessment action', AssessOutcome: 'Assessment outcome', SurgeryType: 'Surgery type', ClosureReason: 'Discharge reason', DocType: 'Document type', MHPSSFormat: 'MHPSS format' };
    return `<h2>Settings</h2>
    <section><h3>Backup and export</h3><p>Download all data as one Excel file (one sheet per table). Do this every week and keep the file safe.</p>
      <button class="primary" data-act="exportAll">Download all data (Excel)</button></section>
    <section><h3>Staff</h3><p class="muted">One person per line: <b>Name | Role</b>. Roles: ${esc(L.Roles.join(', '))}.</p>
      <textarea id="staffTxt" rows="8">${esc(staffText())}</textarea>
      <button data-act="saveStaff">Save staff</button></section>
    <section><h3>Session types</h3><p class="muted">One per line: <b>Session type | Department</b> (P&amp;O, Rehabilitation or MHPSS). Do not rename "Assessment" or "MHPSS session".</p>
      <textarea id="typesTxt" rows="10">${esc(typesText())}</textarea>
      <button data-act="saveTypes">Save session types</button></section>
    <section><h3>Lists</h3><p class="muted">One value per line. One spelling each. No commas in Components, Limb or Roles. Removing a value does not change old rows. Keep <b>${esc(P.FIELD_BRANCH)}</b> in Branch to be asked the governorate.</p>
      <div class="lists">${editable.map(k => `<label>${esc(NAMES[k] || k)}<textarea data-list="${k}" rows="5">${esc(listText(k))}</textarea></label>`).join('')}</div>
      <button data-act="saveLists">Save lists</button></section>
    <section><h3>Numbers and defaults</h3><div class="row wrap filters">
      <label>Flag after days with no visit<input id="setFlag" type="number" value="${esc(S.cfg.settings.FlagDays)}"></label>
      <label>Child = younger than<input id="setChild" type="number" value="${esc(S.cfg.settings.ChildAgeUnder)}"></label>
      <label>Default donor<select id="setDonor">${L.Donor.map(x => `<option${x === S.cfg.settings.DefaultDonor ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
      <label>Center (filled in automatically)<select id="setCenter">${L.Center.map(x => `<option${x === S.cfg.settings.DefaultCenter ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
      <button data-act="saveSettings">Save</button></div></section>
    <section><h3>Who can use the app</h3><p class="muted">Google emails, one per line. Only the admin can change this.</p>
      <textarea id="emailsTxt" rows="5" placeholder="loading…"></textarea><button data-act="saveEmails">Save users</button></section>
    <section><h3>About</h3><p class="muted">Version ${P.APP_VERSION} · ${S.bens.size} people · ${S.visits.size} visits on this device · opened in ${DB.sync.loadMs} ms.
      Signed in as ${esc((DB.user() || {}).email)}. <a href="#" data-act="logout">Sign out</a></p></section>`;
  }
};

/* ───────────── v4.3 helpers: filter row, sub tabs, lists, dashboard ───────────── */
const fsel = (k, label, opts, cur) => `<label>${esc(label)}<select data-k="${k}">${opts.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(cur || '') ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`;
const sub = view => st.sub[view] || { followup: 'chase', records: 'refs', reports: 'dash' }[view];
const subTabs = (view, tabs) => `<div class="subtabs noprint">${tabs.map(([k, l]) => `<a href="#" class="${sub(view) === k ? 'on' : ''}" data-act="sub" data-view="${view}" data-sub="${k}">${esc(l)}</a>`).join('')}</div>`;
const neverChip = id => P.hasAssessment(S, id) ? '' : chip('never seen by P&O', 'bad');
const monthOpts = () => { const t = P.today(); const out = []; let y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7)); for (let i = 0; i < 24; i++) { out.push(y + '-' + String(m).padStart(2, '0')); if (--m === 0) { m = 12; y--; } } return out; };
const monthName = ym => ym ? new Date(ym + '-15T12:00:00').toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) : '';
const monthSel = cur => fsel('month', 'Month', [['', 'All months']].concat(monthOpts().map(m => [m, monthName(m)])), cur);
const branchSel = cur => fsel('branch', 'Branch', [['', 'All']].concat(lists().Branch.map(x => [x, x])), cur);
const opts = (list, all) => [['', all || 'All']].concat(list.map(x => [x, x]));

function callsView() {
  const day = st.callDay || P.addDays(P.today(), 1);
  const list = P.callsFor(S, day).filter(a => !st.branch || a.Branch === st.branch);
  const called = list.filter(a => a.CalledAt).length;
  const by = {}; list.forEach(a => { (by[a.Branch || '(no branch)'] = by[a.Branch || '(no branch)'] || []).push(a); });
  const dname = new Date(day + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  return `<div class="row between head"><div><h2>Calls for ${esc(dname)}</h2><p class="muted small">Everyone with an appointment that day. Call them to remind, then tick Called.</p></div>
    <div class="cards">${`<div class="card"><b>${list.length}</b><span>Appointments</span></div><div class="card"><b>${list.length - called}</b><span>Still to call</span></div>`}</div></div>
    <div class="frow" data-f="calls"><label>Day<input type="date" data-k="day" value="${esc(day)}"></label>${branchSel(st.branch)}<button data-act="xlCalls">Excel</button></div>
    ${Object.keys(by).length ? Object.entries(by).map(([br, a]) => `<section><h3>${esc(br)} <span class="n">${a.length}</span></h3>
    ${table(['Time', 'Name', 'Phone', 'Purpose', 'Called'], a.map(r => `<tr class="${r.CalledAt ? 'called' : ''}"><td>${esc(r.ApptSlot || '—')}</td><td>${nameLink(r.NationalID, r.FullName)}${r.Governorate ? ' <span class="muted small">' + esc(r.Governorate) + '</span>' : ''}</td>
      <td><a href="tel:${esc(r.Phone)}">${esc(r.Phone)}</a>${r.Phone2 ? ` / <a href="tel:${esc(r.Phone2)}">${esc(r.Phone2)}</a>` : ''}</td><td>${esc(r.Purpose)}</td>
      <td class="acts"><button class="link" data-act="editAppt" data-id="${r.ApptID}">change</button> <label class="tick"><input type="checkbox" data-act="called" data-id="${r.ApptID}"${r.CalledAt ? ' checked' : ''}> ${r.CalledAt ? 'Called' + (r.CalledBy ? ' · ' + esc(String(r.CalledBy).split('@')[0]) : '') : 'Called'}</label></td></tr>`))}</section>`).join('')
      : '<section><p class="muted">No appointments on this day.</p></section>'}`;
}

/** Visits marked "referred" but with no referral saved (before v4.3.11 the visit outcome did not make one). */
function missingRefs() {
  const m = P.missingReferrals(S).filter(v => !st.branch || v.Branch === st.branch);
  if (!m.length) return '';
  return `<section class="note warn"><h3>Visits marked referred, with no referral saved <span class="n">${m.length}</span></h3>
    <p class="small">These visits have a "referred" outcome or action but no row here. Press Add referral to save it (Pending), with the visit's date.</p>
    ${table(['Visit date', 'Name', 'Marked as', ''], m.slice(0, 100).map(v => `<tr><td>${esc(v.VisitDate)}</td><td>${nameLink(v.NationalID, v.FullName)}</td><td class="small">${esc(v.Why)}</td>
      <td class="acts"><button class="primary" data-act="refFromVisit" data-id="${esc(v.VisitID)}">Add referral</button></td></tr>`))}</section>`;
}
function refsView() {
  const f = st.rf;
  const list = P.referralList(S, Object.assign({}, f, { branch: st.branch }));
  st.refList = list;
  const c = {}; list.forEach(r => { c[r.Outcome] = (c[r.Outcome] || 0) + 1; });
  const any = f.month || f.org || f.outcome || f.direction || st.branch;
  return `<div class="row between head"><div><h2>Referrals · ${esc(branchName())}</h2><p class="muted small">All referrals, any outcome. Edit to fix details or set the outcome.</p></div>
    <div class="cards"><div class="card"><b>${list.length}</b><span>Referrals</span></div>${lists().RefOutcome.map(o => `<div class="card"><b>${c[o] || 0}</b><span>${esc(o)}</span></div>`).join('')}</div></div>
    <div class="frow" data-f="rf">${monthSel(f.month)}${branchSel(st.branch)}${fsel('org', 'Organization', opts(uniqL(lists().RefOrganization.concat(P.rows(S, 'refs').map(r => r.Organization).filter(Boolean)))), f.org)}
      ${fsel('outcome', 'Outcome', opts(lists().RefOutcome), f.outcome)}${fsel('direction', 'Direction', opts(lists().RefDirection), f.direction)}
      ${any ? '<button data-act="clearF" data-f="rf">Clear</button>' : ''}<button data-act="xlRefs">Excel</button></div>
    ${missingRefs()}
    <section>${table(['Date', 'Name', 'Branch', 'Direction', 'Organization', 'Reason', 'Outcome', ''], list.slice(0, 500).map(r => `<tr><td>${esc(r.RefDate)}</td><td>${nameLink(r.NationalID, r.FullName)}</td><td>${esc(r.Branch)}</td>
      <td>${esc(r.Direction)}</td><td>${esc(r.Organization)}</td><td class="small" dir="auto">${esc(r.Reason)}</td>
      <td>${chip(r.Outcome, r.Outcome === 'Successful' ? 'green' : r.Outcome === 'Pending' ? 'warn' : '')}${r.Outcome === 'Pending' ? ' <span class="muted small">' + r.DaysWaiting + ' days</span>' : r.OutcomeDate ? ' <span class="muted small">' + esc(r.OutcomeDate) + '</span>' : ''}</td>
      <td class="acts"><button data-act="refEdit" data-id="${r.RefID}">Open / edit</button></td></tr>`), 'No referrals match.')}
    ${list.length > 500 ? '<p class="muted small">Showing 500. Excel has them all.</p>' : ''}</section>`;
}

function workView() {
  const f = st.wf;
  const list = P.workList(S, Object.assign({}, f, { branch: st.branch }));
  st.workRows = list;
  const any = f.month || f.type || f.donor || f.limb || f.by || st.branch;
  const techs = uniqL((S.cfg.staff || []).filter(s => s.role === 'P&O technician' || s.role === 'Technical Officer').map(s => s.name).concat(P.rows(S, 'work').map(w => w.DoneBy).filter(Boolean)));
  return `<div class="row between head"><div><h2>Device work · ${esc(branchName())}</h2><p class="muted small">Every device record, one row per limb. Donation = one person on one date; prosthesis = one per limb.</p></div>
    <div class="cards"><div class="card"><b>${list.length}</b><span>Records</span></div><div class="card"><b>${P.donations(list)}</b><span>Donations</span></div>
      <div class="card"><b>${P.prostheses(list)}</b><span>Prostheses</span></div><div class="card"><b>${new Set(list.map(w => w.NationalID)).size}</b><span>People</span></div></div></div>
    <div class="frow" data-f="wf">${monthSel(f.month)}${branchSel(st.branch)}${fsel('type', 'Type', opts(uniqL(lists().WorkType.concat(P.rows(S, 'work').map(w => w.WorkType)))), f.type)}
      ${fsel('donor', 'Donor', opts(lists().Donor), f.donor)}${fsel('limb', 'Limb', [['', 'All'], ['Leg', 'Any leg'], ['Arm', 'Any arm']].concat(lists().Limb.map(x => [x, x])), f.limb)}
      ${fsel('by', 'Done by', opts(techs), f.by)}${any ? '<button data-act="clearF" data-f="wf">Clear</button>' : ''}<button data-act="xlWork">Excel</button></div>
    <section>${table(['Date', 'Name', 'Type', 'Limb', 'Done by', 'Received', 'Donor', 'Branch', ''], list.slice(0, 500).map(w => `<tr><td>${esc(w.WorkDate)}</td><td>${nameLink(w.NationalID, w.FullName)}</td>
      <td>${esc(w.WorkType)}${!P.phaseOfType(w.WorkType) && w.Phase ? ' <span class="muted small">' + esc(w.Phase) + '</span>' : ''}</td><td>${esc([w.Limb, w.LimbLevel].filter(Boolean).join(' · ') || '—')}</td><td>${esc(w.DoneBy)}</td>
      <td class="small" dir="auto">${esc([w.Received, w.Components].filter(Boolean).join(' · '))}</td><td>${esc(w.Donor)}</td><td>${esc(w.Branch)}</td><td class="acts"><button data-act="editWork" data-id="${w.WorkID}">Edit</button></td></tr>`), 'No device work matches.')}
    ${list.length > 500 ? '<p class="muted small">Showing 500. Excel has them all.</p>' : ''}</section>`;
}

/* Dashboard: totals and charts only — no names, IDs or phones (safe to print and share). */
const bars = (rows, o) => {
  o = o || {};
  if (!rows.length) return '<p class="muted">None in this period.</p>';
  const max = Math.max(1, ...rows.map(r => Math.max(r[1], o.two ? r[2] : 0)));
  const bar = (v, cls, lab) => `<div class="bar"><i class="${cls || ''}" style="width:${(v / max * 100).toFixed(1)}%" title="${esc(lab + ': ' + v)}"></i><b>${v}</b></div>`;
  return `<div class="bars">${rows.map(r => `<div class="brow"><span title="${esc(r[0])}">${esc(r[0])}</span><div>${bar(r[1], '', o.two ? o.two[0] + ' · ' + r[0] : r[0])}${o.two ? bar(r[2], 's2', o.two[1] + ' · ' + r[0]) : ''}</div></div>`).join('')}</div>`
    + (o.two ? `<div class="legend"><span><i></i>${esc(o.two[0])}</span><span><i class="s2"></i>${esc(o.two[1])}</span></div>` : '');
};
const cols = rows => {
  const max = Math.max(1, ...rows.map(r => r[1]));
  return `<div class="cols">${rows.map(r => `<div class="col" title="${esc(r[0] + ': ' + r[1])}"><b>${r[1]}</b><i style="height:${(r[1] / max * 100).toFixed(1)}%"></i><span>${esc(r[0])}</span></div>`).join('')}</div>`;
};
function dashView() {
  const t = P.today(), m0 = t.slice(0, 8) + '01', pm = P.addDays(m0, -1);
  const f = st.df || (st.df = { from: m0, to: t });
  const d = P.dashboard(S, Object.assign({}, f, { branch: st.branch }));
  st.dash = d;
  const rng = (l, a, b) => `<button data-act="dashRange" data-from="${a}" data-to="${b}"${f.from === a && f.to === b ? ' class="on"' : ''}>${l}</button>`;
  const tile = (n, l) => `<div class="card"><b>${n}</b><span>${esc(l)}</span></div>`;
  return `<div class="dash"><div class="row between head pdfblock"><div><h2>Dashboard · ${esc(branchName())}</h2><p class="muted">${esc(d.from)} to ${esc(d.to)} · totals only, no names or IDs</p></div>
    <div class="row noprint"><button data-act="dashPdf" class="primary">Download PDF</button><button data-act="dashXl">Excel</button></div></div>
    <div class="row wrap noprint frow" data-f="df">${rng('This month', m0, t)}${rng('Last month', pm.slice(0, 8) + '01', pm)}${rng('This year', t.slice(0, 5) + '01-01', t)}
      <label>From<input type="date" data-k="from" value="${esc(f.from)}"></label><label>To<input type="date" data-k="to" value="${esc(f.to)}"></label>${branchSel(st.branch)}</div>
    <div class="cards tiles pdfblock">${d.tiles.map(x => tile(x[1], x[0])).join('')}</div>
    <div class="dgrid">
      <section class="wide2"><h3>Visits per month</h3><p class="muted small">Last 12 months up to ${esc(monthName(d.to.slice(0, 7)))}.</p>${cols(d.perMonth)}</section>
      <section><h3>Device work: donations and prostheses</h3>${bars(d.workTypes, { two: ['Donations', 'Prostheses'] })}<p class="muted small">A bilateral fitting (two limbs, same day) = 1 donation, 2 prostheses.</p></section>
      <section><h3>People served by gender and age</h3>${bars(d.genderAge)}</section>
      <section><h3>New beneficiaries' limbs by cause of injury</h3>${bars(d.causes)}</section>
      <section><h3>Sessions by type</h3>${bars(d.sessions)}</section>
      <section><h3>Visit outcomes</h3>${bars(d.outcomes)}</section>
      <section><h3>Referral outcomes</h3>${bars(d.refs)}</section>
      <section><h3>People by status today</h3>${bars(d.status)}<p class="muted small">All people now, not only this period.</p></section>
    </div><p class="muted small printonly">P&amp;O Reception dashboard · printed ${esc(t)} · Developed by Younis, P&amp;O Team</p></div>`;
}

/* ───────────── Forms ───────────── */
// field: { n: name, l: label, t: text|date|select|chips|check|textarea|number|radio, list, req, v: value, show: vals => bool, hint, opts }
function openForm(title, sub, fields, onSubmit, okLabel) {
  const dlg = $('#dlg');
  const vals = {};
  fields.forEach(f => {
    if (f.t === 'dmy') { const x = String(f.v || ''); const m = x.match(/^(\d{4})-(\d{2})-(\d{2})$/); vals[f.n + 'D'] = m ? String(Number(m[3])) : ''; vals[f.n + 'M'] = m ? String(Number(m[2])) : ''; vals[f.n + 'Y'] = m ? m[1] : x; return; }
    if (f.n) vals[f.n] = f.v !== undefined ? f.v : (f.t === 'chips' ? [] : f.t === 'check' ? false : '');
  });
  const was = structuredClone(vals); // the form as it opened: shows what the user changed
  const draw = () => {
    $('#dlgBody').innerHTML = fields.map(f => {
      if (f.show && !f.show(vals)) return '';
      if (f.t === 'h') return `<h4>${esc(f.l)}</h4>${f.hint ? `<p class="muted small wide">${esc(f.hint)}</p>` : ''}`;
      if (f.t === 'html') return f.html(vals);
      if (f.t === 'keep') return '';
      if (f.t === 'dmy') return `<div class="field"><span>${esc(f.l)}</span><div class="dmy">${[['D', 'Day', 2, 'dd'], ['M', 'Month', 2, 'mm'], ['Y', 'Year', 4, 'yyyy']].map(([k, l, n, ph]) =>
        `<label><small>${l}</small><input name="${f.n + k}" type="text" inputmode="numeric" maxlength="${n}" placeholder="${ph}" value="${esc(vals[f.n + k])}"></label>`).join('')}</div>${f.hint ? `<small class="muted">${esc(f.hint)}</small>` : ''}</div>`;
      const opts = typeof f.list === 'function' ? f.list(vals) : (Array.isArray(f.list) ? f.list : (lists()[f.list] || [])).slice();
      if ((f.t === 'select' || f.t === 'radio') && was[f.n] && !opts.includes(was[f.n])) opts.push(was[f.n]); // an old value that was taken off the list stays visible
      const lab = `<span>${esc(typeof f.l === 'function' ? f.l(vals) : f.l)}${f.req ? ' <i>*</i>' : ''}</span>`;
      let inp;
      if (f.t === 'select') inp = `<select name="${f.n}"><option value=""></option>${opts.map(o => `<option${o === vals[f.n] ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
      else if (f.t === 'radio') inp = `<div class="chips">${opts.map(o => `<label class="ch${o === vals[f.n] ? ' on' : ''}"><input type="radio" name="${f.n}" value="${esc(o)}"${o === vals[f.n] ? ' checked' : ''}>${esc(o)}</label>`).join('')}</div>`;
      else if (f.t === 'chips') inp = `<div class="chips">${opts.map(o => `<label class="ch${vals[f.n].includes(o) ? ' on' : ''}"><input type="checkbox" data-multi="${f.n}" value="${esc(o)}"${vals[f.n].includes(o) ? ' checked' : ''}>${esc(o)}</label>`).join('')}${opts.length ? '' : '<span class="muted">none</span>'}</div>`;
      else if (f.t === 'check') return `<label class="field check${f.wide ? ' wide' : ''}"><input type="checkbox" name="${f.n}"${vals[f.n] ? ' checked' : ''}> ${f.bold ? '<b>' + esc(f.l) + '</b>' : esc(f.l)}</label>`;
      else if (f.t === 'textarea') inp = `<textarea name="${f.n}" rows="${f.rows || 2}" dir="auto">${esc(vals[f.n])}</textarea>`;
      else inp = `<input name="${f.n}" type="${f.t || 'text'}" value="${esc(vals[f.n])}" dir="auto"${f.t === 'tel' ? ' inputmode="tel"' : ''}${f.n === 'NationalID' ? ' inputmode="numeric" maxlength="9"' : ''}>`;
      return `<label class="field${f.wide ? ' wide' : ''}">${lab}${inp}${f.hint ? `<small class="muted">${esc(typeof f.hint === 'function' ? f.hint(vals) : f.hint)}</small>` : ''}</label>`;
    }).join('');
  };
  const read = e => {
    const el = e.target;
    if (el.dataset.multi) { const a = vals[el.dataset.multi]; const i = a.indexOf(el.value); if (el.checked && i < 0) a.push(el.value); if (!el.checked && i > -1) a.splice(i, 1); }
    else if (el.name in vals) vals[el.name] = el.type === 'checkbox' ? el.checked : el.value;
    else return false;
    return true;
  };
  $('#dlgTitle').textContent = title;
  $('#dlgSub').innerHTML = sub || '';
  $('#dlgErr').textContent = '';
  $('#dlgOk').textContent = okLabel || 'Save';
  $('#dlgOk').hidden = false;
  const body = $('#dlgBody');
  const isText = el => el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && /^(text|tel|number|search)$/.test(el.type));
  // typing never redraws the form (keeps the cursor); ticks, choices and dates redraw it (to show or hide fields)
  body.onchange = e => { if (isText(e.target)) { read(e); return; } if (read(e)) { const sc = dlg.scrollTop; draw(); dlg.scrollTop = sc; } };
  body.oninput = e => {
    if (!isText(e.target) || !read(e)) return;
    const f = fields.find(x => x.n === e.target.name);
    if (f && typeof f.hint === 'function') { const sm = e.target.parentElement.querySelector('small'); const h = f.hint(vals); if (sm) sm.textContent = h; else if (h) e.target.insertAdjacentHTML('afterend', `<small class="muted">${esc(h)}</small>`); }
  };
  $('#dlgOk').onclick = ev => {
    ev.preventDefault();
    try {
      const miss = fields.filter(f => f.req && (!f.show || f.show(vals)) && (Array.isArray(vals[f.n]) ? !vals[f.n].length : !String(vals[f.n]).trim()));
      if (miss.length) throw new P.UserError('Please fill: ' + miss.map(f => typeof f.l === 'function' ? f.l(vals) : f.l).join(', '));
      const msg = onSubmit(vals, was);
      dlg.close();
      if (msg) toast(msg);
    } catch (e) { $('#dlgErr').textContent = e instanceof P.UserError ? e.message : 'Error: ' + e.message; if (!(e instanceof P.UserError)) console.error(e); }
  };
  draw();
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
  const first = body.querySelector('input:not([type=checkbox]):not([type=radio]),select,textarea');
  if (first && !('ontouchstart' in window)) first.focus();
}
$('#dlgCancel').onclick = e => { e.preventDefault(); $('#dlg').close(); };

/** For an edit form: call it when the form opens; on Save it gives the values to save, with what others changed meanwhile (see P.mergeEdit).
 *  map turns the form's boxes into the row's fields. */
function editing(k, id, map) {
  const opened = S[k].get(id), known = {};
  return (vals, was) => { const m = map || (x => x); return P.mergeEdit(opened, S[k].get(id) || opened, m(structuredClone(was)), m(vals), known); };
}
/** Save an edit; the change log gets each changed field (old → new). */
function saveEdit(res, action, details) {
  if (!res.result.length) return 'No changes';
  DB.save(res.writes, action, details + ': ' + res.result.join('; '));
  return 'Saved · ' + res.result.length + ' change' + (res.result.length > 1 ? 's' : '');
}
function savePerson(res, action, id) { DB.save(res.writes, action, id + (res.changes.length ? ': ' + res.changes.join('; ') : '')); return res.result; }
function apply(res, action, details) { DB.save(res.writes, action, details); return res.result; }
const benName = id => (S.bens.get(id) || {}).FullName || id;
const who = id => `<b dir="auto">${esc(benName(id))}</b> · ${esc(id)}`;

const BRANCH_FIELDS = (b) => [
  { n: 'Branch', l: 'Branch', t: 'radio', list: 'Branch', req: true, v: b.Branch !== undefined ? b.Branch : (st.branch || lists().Branch[0]) },
  { n: 'Governorate', l: 'Governorate', t: 'radio', list: 'Governorate', req: true, wide: true, v: b.Governorate || '', show: v => v.Branch === P.FIELD_BRANCH }
];
/* Date of birth: three labelled boxes, no calendar. Only the year is fine when the full date is not known. */
const DOB_FIELD = b => ({ n: 'Dob', l: 'Date of birth', t: 'dmy', v: b.DateOfBirth || b.BirthYear || '', hint: 'Only the year? Leave Day and Month empty.' });
const BEN_EXTRA = [
  { t: 'h', l: '2 · Ask now if possible' },
  { n: 'Gender', l: 'Gender', t: 'radio', list: 'Gender' }
];
const dobVals = v => P.dobFromParts(v.DobD, v.DobM, v.DobY);
/* Limbs: tick each limb, then its cause of injury and level. Cause, date and hospital can be the same for all limbs. */
function limbFields(init) {
  const names = lists().Limb;
  const ticked = v => names.map((_, i) => i).filter(i => v['lb' + i]);
  const shareShown = (v, i) => v['lb' + i] && (!v.limbSame || ticked(v).length < 2 || ticked(v)[0] === i);
  const lab = (i, what) => v => (v.limbSame && ticked(v).length > 1 ? what + ' (all limbs)' : names[i] + ' · ' + what.toLowerCase());
  const has = i => init.find(l => l.Limb === names[i]);
  const first = init[0] || {};
  const same = init.length < 2 || init.every(l => l.Cause === first.Cause && l.AmputationDate === first.AmputationDate && l.HospitalName === first.HospitalName);
  const f = [{ t: 'h', l: '3 · Limbs', hint: 'Tick every limb affected. A person with both legs has two limbs, each with its own level and cause of injury.' }];
  names.forEach((nm, i) => f.push({ n: 'lb' + i, l: nm, t: 'check', bold: true, v: !!has(i) }));
  f.push({ n: 'limbSame', l: 'Same cause of injury, date and hospital for all limbs', t: 'check', wide: true, v: same, show: v => ticked(v).length > 1 });
  names.forEach((nm, i) => {
    const o = has(i) || {};
    const show = v => !!v['lb' + i];
    const src = v => (v.limbSame && ticked(v).length > 1 ? ticked(v)[0] : i);
    f.push({ t: 'h', l: nm, show },
      { n: 'lx' + i, l: lab(i, 'Cause of injury'), t: 'select', list: () => uniqL(lists().Cause.concat(o.Cause ? [o.Cause] : [])), v: o.Cause || '', show: v => shareShown(v, i),
        hint: o.CauseDetail ? 'Written before: ' + o.CauseDetail : '' },
      { n: 'll' + i, l: 'Level', t: 'select', list: () => P.levelList(S, nm), v: o.Level || '', show, hint: v => v['lx' + src(v)] === 'Nerve injury' ? 'Optional for a nerve injury' : '' },
      { n: 'ld' + i, l: lab(i, 'Date of amputation'), t: 'date', v: o.AmputationDate || '', show: v => shareShown(v, i) },
      { n: 'lh' + i, l: lab(i, 'Hospital name'), v: o.HospitalName || '', show: v => shareShown(v, i) },
      { n: 'lz' + i, t: 'keep', v: o.CauseDetail || '' });
  });
  return f;
}
function limbsFromVals(v) {
  const names = lists().Limb;
  const t = names.map((_, i) => i).filter(i => v['lb' + i]);
  const src = i => (v.limbSame && t.length > 1 ? t[0] : i);
  return t.map(i => ({ Limb: names[i], Cause: v['lx' + src(i)] || '', CauseDetail: v['lz' + i] || '', Level: v['ll' + i] || '',
    AmputationDate: v['ld' + src(i)] || '', HospitalName: v['lh' + src(i)] || '' }));
}
const BEN_LATER = [
  { t: 'h', l: '4 · More (can be filled later)' },
  { n: 'Phone2', l: 'Second phone', t: 'tel' },
  { n: 'ReferralSource', l: 'Referral source', t: 'select', list: v => uniqL(lists().ReferralSource.concat(lists().RefOrganization)) },
  { n: 'GeneralAssessmentInSurveyCTO', l: 'General assessment in SurveyCTO', t: 'radio', list: 'YesNo' },
  { n: 'Notes', l: 'Notes', t: 'textarea', wide: true }
];
/** Which limb(s) the device is for. Several limbs = one row each. */
const limbPick = (bv, show) => ({ n: 'Limbs', l: 'For which limb', t: 'chips', wide: true, list: bv.limbs.map(l => l.Limb + ''), v: bv.limbs.length === 1 ? [bv.limbs[0].Limb] : [],
  show: v => show(v) && bv.limbs.length > 0, hint: bv.limbs.length > 1 ? 'Tick both for a pair: each limb is saved as its own row (counted as two prostheses).' : '' });
const uniqL = a => a.filter((x, i) => a.indexOf(x) === i);
const techList = () => { const t = (S.cfg.staff || []).filter(s => s.role === 'P&O technician' || s.role === 'Technical Officer').map(s => s.name); return t.length ? t : (S.cfg.staff || []).map(s => s.name); };
const AFTER_REG = ['Start the visit now', "Add to today's open visits", 'Just save'];

/* New visit: pick the person first. Not found → register, then the visit continues. */
function newVisitDialog() {
  const dlg = $('#dlg');
  $('#dlgTitle').textContent = 'New visit · who came in?';
  $('#dlgSub').innerHTML = '<span class="muted">Search by name, National ID or phone.</span>';
  $('#dlgErr').textContent = '';
  $('#dlgOk').hidden = true;
  const body = $('#dlgBody');
  body.onchange = null;
  body.innerHTML = `<input id="vq" class="big wide" placeholder="Name, National ID or phone" autocomplete="off" dir="auto"><div id="vres" class="wide"></div>`;
  const draw = () => {
    const q = $('#vq').value.trim();
    const all = q.length >= 2 ? P.search(S, q) : [], hits = all.slice(0, 12);
    const stOf = id => { try { return P.statusOne(S, id).CurrentStatus; } catch (e) { return ''; } };
    $('#vres').innerHTML = (q.length < 2 ? '<p class="muted">Type at least 2 letters or digits.</p>'
      : hits.length ? hits.map(b => `<div class="vrow"><div class="grow"><b dir="auto">${esc(b.FullName)}</b><br><span class="muted small">ID ${esc(b.NationalID)} · ${esc(b.Phone)} · ${esc(b.Branch)}</span></div>
        ${chip(stOf(b.NationalID))}<button class="primary" data-act="walkin" data-id="${esc(b.NationalID)}">Record now</button><button data-act="addWaiting" data-id="${esc(b.NationalID)}">Add to waiting</button></div>`).join('')
      : '<p class="muted">Nobody found with this name, ID or phone.</p>')
      + (all.length > hits.length ? `<p class="muted">Showing ${hits.length} of ${all.length}. Type more of the name, or the ID or phone.</p>` : '')
      + `<div class="notfound"><span><b>Not in the list?</b> Register them first. The visit continues right after.</span><button data-act="registerFromVisit">Register new person</button></div>`;
  };
  body.oninput = e => { if (e.target.id === 'vq') draw(); };
  draw();
  if (!dlg.open) dlg.showModal();
  $('#vq').focus();
}

/** Referral fields shown in visit forms when the outcome / action is "refer out": saved in Referrals as Pending. */
const referFields = show => [
  { n: 'RefOrganization', l: 'Referred to (organisation)', t: 'select', list: 'RefOrganization', req: true, show, hint: 'Saved in Referrals as Pending. Set the outcome there later.' },
  { n: 'RefFocalPoint', l: 'Focal point', show },
  { n: 'RefReason', l: 'Referral reason', t: 'textarea', wide: true, show }
];
const referOf = v => v.RefOrganization ? { Organization: v.RefOrganization, FocalPoint: v.RefFocalPoint, Reason: v.RefReason } : null;
const ACT = {
  nav: d => { $('#gq').value = ''; st.q = ''; if (d.sub) st.sub[d.view] = d.sub; go(d.view); },
  sub: d => { st.sub[d.view] = d.sub; render(); },
  clearF: d => { st[d.f] = d.f === 'pf' ? { dateKind: 'reg' } : {}; st.branch = ''; localStorage.setItem('po.branch', ''); fillBranch(); render(); },
  more: d => { st.lim[d.k] += 20; render(); },
  called: (d, el) => { apply(P.markCalled(S, d.id, el.checked, (DB.user() || {}).email), 'Called', d.id); },
  finish: d => {
    const v = S.visits.get(d.id);
    const edit = editing('visits', d.id);
    openForm('Finish visit', who(v.NationalID) + `<br><span class="muted">Done: ${esc(v.SessionTypes || 'nothing recorded yet')}. Choose the outcome after the session.</span>`, [
      { n: 'VisitOutcome', l: 'Visit outcome', t: 'radio', list: 'VisitOutcome', req: true, wide: true },
      ...referFields(x => P.isReferOut(x.VisitOutcome) && !P.visitReferral(S, d.id)),
      { n: 'Notes', l: 'Notes', t: 'textarea', wide: true },
      { t: 'html', html: () => P.hasAssessment(S, v.NationalID) || P.asList(v.SessionTypes).includes('Assessment') ? '' : '<p class="note warn wide">This person has never had a P&amp;O assessment. Everyone should see P&amp;O at least once: record an assessment or book one.</p>' }
    ], (x, was) => { edit({ VisitOutcome: x.VisitOutcome }, was); const r = apply(P.setVisitOutcome(S, d.id, x.VisitOutcome, x.Notes, referOf(x)), 'Visit outcome', d.id); return 'Visit finished · ' + x.VisitOutcome + (typeof r === 'string' ? ' · referral saved (Pending)' : ''); }, 'Finish visit');
  },
  refEdit: d => {
    const r = S.refs.get(d.id);
    const edit = editing('refs', d.id);
    openForm('Referral', who(r.NationalID) + ` · <a href="#" data-act="open" data-id="${esc(r.NationalID)}">open person</a>`, [
      { n: 'RefDate', l: 'Date', t: 'date', req: true, v: r.RefDate },
      { n: 'Branch', l: 'Branch (where it was made)', t: 'radio', list: 'Branch', v: P.branchOf(S, 'refs', r) },
      { n: 'Direction', l: 'Direction', t: 'radio', list: 'RefDirection', req: true, v: r.Direction },
      { n: 'Organization', l: 'Organization (from / to)', t: 'select', list: () => uniqL(lists().RefOrganization.concat([r.Organization])), req: true, v: r.Organization },
      { n: 'FocalPoint', l: 'Focal point', v: r.FocalPoint || '' },
      { n: 'Reason', l: 'Reason', t: 'textarea', wide: true, v: r.Reason || '' },
      { n: 'Outcome', l: 'Outcome', t: 'radio', list: 'RefOutcome', req: true, wide: true, v: r.Outcome || 'Pending' },
      { n: 'OutcomeDate', l: 'Outcome date', t: 'date', v: r.OutcomeDate || P.today(), show: v => v.Outcome !== 'Pending' },
      { n: 'InSurveyCTO', l: 'Entered in SurveyCTO?', t: 'radio', list: 'YesNo', v: r.InSurveyCTO || '', show: v => v.Outcome === 'Successful' },
      { n: 'Notes', l: 'Notes', t: 'textarea', wide: true, v: r.Notes || '' }
    ], (v, was) => saveEdit(P.updateReferral(S, d.id, edit(v, was)), 'Edit referral', r.NationalID + ' ' + d.id));
  },
  xlPeople: () => xlList('People', st.peopleList.map(r => { const b = S.bens.get(r.NationalID) || {}; return { NationalID: r.NationalID, FullName: r.FullName, Phone: b.Phone, Branch: b.Branch, Governorate: b.Governorate, Status: r.CurrentStatus, Case: r.CaseNo, RegDate: b.RegDate, LastVisit: r.LastVisitDate, DaysSinceLastVisit: r.DaysSinceLastVisit, Limbs: r.Limbs, Diagnosis: r.LatestDiagnosis, EverAssessed: P.hasAssessment(S, r.NationalID) ? 'Yes' : 'No' }; })),
  xlRefs: () => xlList('Referrals', st.refList.map(r => ({ Date: r.RefDate, NationalID: r.NationalID, FullName: r.FullName, Phone: r.Phone, Branch: r.Branch, Direction: r.Direction, Organization: r.Organization, FocalPoint: r.FocalPoint, Reason: r.Reason, Outcome: r.Outcome, OutcomeDate: r.OutcomeDate, DaysWaiting: r.DaysWaiting, InSurveyCTO: r.InSurveyCTO, Notes: r.Notes }))),
  xlWork: () => xlList('Device work', st.workRows.map(w => ({ Date: w.WorkDate, NationalID: w.NationalID, FullName: w.FullName, Branch: w.Branch, Type: w.WorkType, Phase: w.Phase, Limb: w.Limb, Level: w.LimbLevel, DoneBy: w.DoneBy, Received: w.Received, Components: w.Components, Donor: w.Donor, Source: w.DeviceSource, Gender: w.Gender, Age: w.AgeAtEvent, AgeGroup: w.AgeGroup, Notes: w.Notes })),
    [['Records', st.workRows.length], ['Donations (one per person per date)', P.donations(st.workRows)], ['Prostheses (one per limb)', P.prostheses(st.workRows)]]),
  xlCalls: () => { const day = st.callDay || P.addDays(P.today(), 1); xlList('Calls ' + day, P.callsFor(S, day).filter(a => !st.branch || a.Branch === st.branch).map(a => ({ Branch: a.Branch, Time: a.ApptSlot, FullName: a.FullName, Phone: a.Phone, Phone2: a.Phone2, Purpose: a.Purpose, Called: a.CalledAt ? 'Yes' : '' }))); },
  dashRange: d => { st.df = { from: d.from, to: d.to }; render(); },
  /* A real PDF file (window.print does nothing in an installed app on phones). Pages break between charts. */
  dashPdf: async () => {
    toast('Making the PDF…');
    const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas-pro'), import('jspdf')]);
    const el = document.querySelector('.dash');
    el.classList.add('pdfmode');
    let canvas, cuts;
    try {
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const top = el.getBoundingClientRect().top;
      // places where a page may end: under each block
      cuts = [...el.querySelectorAll('.pdfblock, .dgrid > section')].map(x => x.getBoundingClientRect().bottom - top + 6);
      canvas = await html2canvas(el, { scale: 2, backgroundColor: '#ffffff', logging: false });
    } finally { el.classList.remove('pdfmode'); }
    const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
    const W = 190, H = 277, k = canvas.width / el.scrollWidth; // canvas px per css px
    const pagePx = Math.floor(H / W * canvas.width);
    const ends = uniqL(cuts.map(c => Math.round(c * k)).filter(c => c > 0 && c <= canvas.height)).sort((a, b) => a - b).concat(canvas.height);
    let y = 0, first = true;
    while (y < canvas.height - 4) {
      let end = Math.max(...ends.filter(c => c > y && c - y <= pagePx), 0);
      if (!end) end = Math.min(y + pagePx, canvas.height); // one block taller than a page
      const part = document.createElement('canvas'); part.width = canvas.width; part.height = end - y;
      part.getContext('2d').drawImage(canvas, 0, y, canvas.width, end - y, 0, 0, canvas.width, end - y);
      if (!first) pdf.addPage();
      pdf.addImage(part.toDataURL('image/jpeg', 0.92), 'JPEG', 10, 10, W, (end - y) * W / canvas.width);
      first = false; y = end;
    }
    const d = st.dash;
    pdf.save('P&O dashboard ' + d.from + ' to ' + d.to + (st.branch ? ' ' + st.branch : '') + '.pdf');
    toast('PDF downloaded');
  },
  dashXl: async () => {
    const d = st.dash, R = [[{ value: 'P&O dashboard ' + d.from + ' to ' + d.to + (st.branch ? ' · ' + st.branch : ''), fontWeight: 'bold' }]];
    const part = (title, rows, heads) => { R.push([]); R.push([{ value: title, fontWeight: 'bold' }]); if (heads) R.push(heads.map(h => ({ value: h, fontWeight: 'bold' }))); rows.forEach(r => R.push(r.map((x, i) => i ? { value: Number(x) || 0, type: Number } : { value: String(x) }))); };
    part('Totals', d.tiles); part('Visits per month', d.perMonth); part('Device work', d.workTypes, ['Type', 'Donations', 'Prostheses']);
    part('People served by gender and age', d.genderAge); part('Cause of injury (new beneficiaries, per limb)', d.causes); part('Sessions by type', d.sessions);
    part('Visit outcomes', d.outcomes); part('Referral outcomes', d.refs); part('People by status today', d.status);
    await downloadXlsx([{ sheet: 'Dashboard', data: R, columns: [{ width: 45 }, { width: 14 }, { width: 14 }] }], 'P&O dashboard ' + d.from + ' to ' + d.to + '.xlsx');
  },
  open: d => go('ben', { benId: d.id, hist: 'All' }),
  back: () => go(st.prev && st.prev !== 'ben' ? st.prev : 'people'),
  hist: d => { st.hist = d.v; render(); },
  repRange: d => { const f = Object.assign({}, st.repF || { branch: st.branch }, Object.fromEntries(new FormData($('#repForm')).entries()), { from: d.from, to: d.to }); st.repF = f; st.rep = P.report(S, f); render(); },
  newVisit: () => newVisitDialog(),
  addWaiting: d => {
    const vid = apply(P.addVisit(S, { NationalID: d.id, Branch: st.branch || undefined }), 'Arrived (walk-in)', d.id);
    const v = S.visits.get(vid) || {};
    $('#dlg').close(); go('today');
    toast(P.asList(v.SessionTypes).length || P.rows(S, 'work').some(w => w.LinkedVisitID === vid && P.isLive(w)) ? 'Already seen today: use "Add more" in Done today' : 'Added to Waiting now');
  },
  logout: () => DB.logout(),
  login: () => DB.login().catch(e => toast('Sign-in failed: ' + e.message, true)),

  register: d => {
    const QUICK = 'Quick register (basics only)', FULL = 'Full details';
    const full = f => Object.assign({}, f, { show: v => v.mode === FULL && (!f.show || f.show(v)) });
    openForm('New person', 'Quick register takes only the basics and opens their visit for today. The rest can be filled later; Follow-up lists what is missing.', [
      { n: 'mode', l: 'Form', t: 'radio', wide: true, list: [QUICK, FULL], v: QUICK },
      { t: 'h', l: '1 · Basic details (needed now)' },
      { n: 'NationalID', l: 'National ID (9 digits)', show: v => !v.noId, hint: v => v.NationalID && v.NationalID.length === 9 ? (P.validId(v.NationalID) ? '✓ ID is correct' : '✗ This ID is not correct. Check the digits.') : '' },
      { n: 'noId', l: 'No ID yet (use a temporary ID)', t: 'check' },
      { n: 'FullName', l: 'Full name', req: true, wide: true },
      { n: 'Phone', l: 'Phone', t: 'tel', req: true },
      { n: 'Address', l: 'Address', req: true },
      ...BRANCH_FIELDS({}),
      { n: 'then', l: 'After saving', t: 'radio', wide: true, list: AFTER_REG, v: d && d.fromVisit ? AFTER_REG[0] : AFTER_REG[1], show: v => v.mode === FULL },
      ...BEN_EXTRA.map(full), full(DOB_FIELD({})), ...limbFields([]).map(full), ...BEN_LATER.map(full)
    ], v => {
      if (v.mode === QUICK) { v.then = d && d.fromVisit ? AFTER_REG[0] : AFTER_REG[1]; Object.keys(v).forEach(k => { if (/^(lb\d|Gender|Dob|Phone2|ReferralSource|General|Notes)/.test(k)) v[k] = typeof v[k] === 'boolean' ? false : ''; }); }
      Object.assign(v, dobVals(v));
      v.Limbs = limbsFromVals(v);
      v.arrivedNow = v.then !== AFTER_REG[2];
      const r = apply(P.register(S, v), 'Register', v.NationalID || 'temporary ID');
      if (v.then === AFTER_REG[0] && r.visitId) setTimeout(() => ACT.tick({ id: r.visitId }), 0);
      else if (r.visitId) go('today'); else go('ben', { benId: r.NationalID, hist: 'All' });
      return 'Registered ' + r.NationalID + (r.temp ? ' (temporary ID)' : '') + (r.visitId && v.then === AFTER_REG[1] ? " · added to today's open visits" : '');
    }, 'Save');
  },

  editBen: d => {
    const b = S.bens.get(d.id);
    const edit = editing('bens', d.id, v => { delete v.undefined; return Object.assign(v, dobVals(v), { Limbs: limbsFromVals(v) }); });
    openForm('Edit details', who(d.id), [
      { n: 'FullName', l: 'Full name', req: true, wide: true, v: b.FullName || '' },
      { n: 'Phone', l: 'Phone', t: 'tel', req: true, v: b.Phone || '' },
      { n: 'Address', l: 'Address', v: b.Address || '' },
      ...BRANCH_FIELDS(b),
      { n: 'RegDate', l: 'Registered on', t: 'date', v: b.RegDate || '', hint: 'Counted as a new beneficiary in this month.' },
      { n: 'RegBranch', l: 'Registered at', t: 'radio', list: 'Branch', v: P.branchOf(S, 'bens', b), hint: 'Counted as a new beneficiary here. Change it only if the wrong branch was chosen when registering. If they moved to another branch, leave it.' },
      ...BEN_EXTRA.map(f => Object.assign({}, f, { v: b[f.n] || '' })), DOB_FIELD(b), ...limbFields(P.limbsOf(b)), ...BEN_LATER.map(f => Object.assign({}, f, { v: b[f.n] || '' }))
    ].map(f => f.t === 'h' ? Object.assign({}, f, { v: undefined }) : f), (v, was) => {
      const r = savePerson(P.updateBen(S, d.id, edit(v, was)), 'Edit person', d.id);
      return 'Saved · record ' + r.toLowerCase();
    });
  },

  /* Follow-up "Complete": asks only what is missing. */
  complete: d => {
    const b = S.bens.get(d.id);
    const m = P.missingFields(b);
    const f = [];
    if (m.includes('Gender')) f.push({ n: 'Gender', l: 'Gender', t: 'radio', list: 'Gender' });
    if (m.includes('DateOfBirth')) f.push(DOB_FIELD(b));
    if (m.includes('ReferralSource')) f.push(BEN_LATER[2]);
    if (m.includes('GeneralAssessmentInSurveyCTO')) f.push(BEN_LATER[3]);
    if (m.includes('Limbs')) f.push(...limbFields(P.limbsOf(b)));
    const edit = editing('bens', d.id, v => {
      const ch = {};
      ['Gender', 'ReferralSource', 'GeneralAssessmentInSurveyCTO'].forEach(k => { if (m.includes(k) && v[k]) ch[k] = v[k]; });
      if (m.includes('DateOfBirth')) Object.assign(ch, dobVals(v));
      if (m.includes('Limbs')) ch.Limbs = limbsFromVals(v);
      return ch;
    });
    openForm('Complete missing information', who(d.id) + `<br><span class="muted">Missing: ${esc(miss(m))}</span>`, f, (v, was) => {
      const r = savePerson(P.updateBen(S, d.id, edit(v, was)), 'Complete person', d.id);
      return 'Saved · record ' + r.toLowerCase();
    });
  },

  registerFromVisit: () => ACT.register({ fromVisit: true }),
  walkin: d => {
    const visitId = apply(P.addVisit(S, { NationalID: d.id, Branch: st.branch || undefined }), 'Arrived (walk-in)', d.id);
    ACT.tick({ id: visitId });
  },
  arrived: d => { apply(P.arrived(S, d.id), 'Arrived', d.id); toast('Added to the waiting queue'); },
  cancelAppt: d => openForm('Cancel appointment', '', [{ n: 'note', l: 'Reason (optional)', t: 'textarea', wide: true }],
    v => { apply(P.cancelAppointment(S, d.id, v.note), 'Cancel appointment', d.id); return 'Appointment cancelled'; }, 'Cancel appointment'),

  tick: d => {
    const visit = S.visits.get(d.id);
    const bv = P.benView(S, visit.NationalID);
    const role = P.staffRole(S);
    const staffOf = r => (S.cfg.staff || []).filter(s => s.role === r).map(s => s.name);
    const prevWork = P.rows(S, 'work').filter(w => w.LinkedVisitID === d.id && P.isLive(w)).map(w => w.WorkType);
    const hasA = P.rows(S, 'assess').some(a => a.VisitID === d.id && P.isLive(a));
    const done = P.asList(visit.SessionTypes).filter(x => x !== 'Assessment' || hasA); // assessment voided: it can be ticked again
    const isA = v => v.SessionTypes.includes('Assessment') && !hasA;
    // who assessed / which physio / which technician come from the staff already ticked in part 1: asked again only if more than one fits
    const TECH = ['P&O technician', 'Technical Officer'];
    const picked = (v, roles) => v.StaffNames.filter(n => v.roles.includes(role[n]) && (!roles || roles.includes(role[n])));
    const pickOr = (v, roles, all) => { const p = picked(v, roles); return p.length ? p : all(); };
    const one = (v, roles) => { const p = picked(v, roles); return p.length === 1 ? p[0] : ''; };
    const fromTicked = (v, roles) => picked(v, roles).length !== 1;
    const edit = editing('visits', d.id);
    openForm('Record what happened', who(visit.NationalID) + ` · arrived ${esc(P.hhmm(visit.CreatedAt))}` + (visit.LinkedApptID && S.appts.get(visit.LinkedApptID) ? ' · appointment: ' + esc(S.appts.get(visit.LinkedApptID).Purpose) : ' · walk-in') + (done.length || prevWork.length ? `<br><span class="muted">Already saved: ${esc(done.concat(prevWork).join(', '))}. Tick only what is new.</span>` : ''), [
      { t: 'h', l: '1 · Who worked with them' },
      { n: 'roles', l: 'Roles', t: 'chips', list: 'Roles', v: P.asList(visit.StaffInvolved), wide: true },
      { n: 'StaffNames', l: 'Who', t: 'chips', wide: true, list: v => v.roles.flatMap(staffOf), show: v => v.roles.length > 0, v: P.asList(visit.StaffNames) },
      { t: 'h', l: '2 · What was done', hint: 'Tick all that apply.' },
      { n: 'SessionTypes', l: 'Sessions', t: 'chips', list: () => lists().SessionTypes.filter(x => !done.includes(x)), wide: true },
      { n: 'workType', l: 'Device work', t: 'radio', list: () => ['None'].concat(lists().WorkType), v: 'None', wide: true, hint: 'For a pair (for example TT on one leg and TF on the other) save one type, then press Record again for the other limb.' },
      { t: 'h', l: '3 · Details', hint: 'Only for what you ticked above.', show: v => v.workType !== 'None' || v.SessionTypes.includes('MHPSS session') || isA(v) },
      { n: 'MHPSSFormat', l: 'MHPSS format', t: 'radio', list: 'MHPSSFormat', v: 'Individual', show: v => v.SessionTypes.includes('MHPSS session') },
      limbPick(bv, v => v.workType !== 'None'),
      { n: 'Phase', l: 'Prosthesis type', t: 'radio', list: 'Phase', v: visit.Phase || bv.ben.lastPhase || '', show: v => v.workType !== 'None' && !P.phaseOfType(v.workType), hint: 'Temporary or Definitive, if it applies' },
      { n: 'DoneBy', l: 'Done by (technician)', t: 'radio', list: v => pickOr(v, TECH, techList), show: v => v.workType !== 'None' && fromTicked(v, TECH), wide: true },
      { n: 'Received', l: 'What the beneficiary received', t: 'textarea', wide: true, show: v => v.workType !== 'None' },
      { n: 'Components', l: 'Components used (optional)', t: 'chips', list: 'Components', wide: true, show: v => v.workType !== 'None' && !P.isMaintType(v.workType), req: false },
      { n: 'DeviceSource', l: 'Device source', t: 'radio', list: 'DeviceSource', v: 'HI', show: v => v.workType !== 'None' },
      { n: 'Item', l: 'Item / details', show: v => v.workType !== 'None' },
      { n: 'CertificateArchived', l: 'Certificate archived', t: 'check', show: v => v.workType !== 'None' },
      { n: 'AssessedBy', l: 'Assessed by', t: 'radio', list: v => pickOr(v, TECH, () => picked(v).length ? picked(v) : (S.cfg.staff || []).map(s => s.name)), show: v => isA(v) && fromTicked(v, TECH) },
      { n: 'Physio', l: 'Physio who saw them', t: 'radio', list: v => pickOr(v, ['Physio'], () => staffOf('Physio')), show: v => isA(v) && picked(v, ['Physio']).length > 1 },
      { t: 'html', html: v => `<p class="muted small wide">From the staff ticked above: ${esc([one(v, TECH) && (isA(v) ? 'assessed by ' : 'done by ') + one(v, TECH), isA(v) && one(v, ['Physio']) && 'physio ' + one(v, ['Physio'])].filter(Boolean).join(' · '))}</p>`,
        show: v => (isA(v) || v.workType !== 'None') && (!!one(v, TECH) || (isA(v) && !!one(v, ['Physio']))) },
      { n: 'Diagnosis', l: 'Diagnosis (التشخيص)', t: 'textarea', wide: true, show: isA },
      { n: 'AssessOutcome', l: 'Assessment outcome', t: 'select', list: 'AssessOutcome', show: isA },
      { n: 'Action', l: 'Action (decision)', t: 'select', list: 'AssessAction', req: true, show: isA },
      { n: 'SurgerySinceLast', l: 'Surgery since last assessment?', t: 'radio', list: 'YesNo', show: v => isA(v) && bv.assessments.some(P.isLive) },
      { n: 'SurgeryType', l: 'Surgery type', t: 'select', list: 'SurgeryType', show: v => v.SurgerySinceLast === 'Yes' },
      { n: 'SurgeryDate', l: 'Surgery date', t: 'date', show: v => v.SurgerySinceLast === 'Yes' },
      { n: 'SurgeryLimbs', l: 'Which limb had the surgery?', t: 'chips', list: bv.limbs.map(l => l.Limb), wide: true, show: v => v.SurgerySinceLast === 'Yes' && bv.limbs.length > 1 },
      ...bv.limbs.map((l, i) => ({ n: 'al' + i, l: l.Limb + ' · level now', t: 'select', list: () => P.levelList(S, l.Limb), v: l.LevelNow || '', show: isA })),
      { t: 'html', html: () => `<p class="note warn wide">No limbs recorded for this person yet. Add them in Edit details so each limb's level is kept.</p>`, show: v => isA(v) && !bv.limbs.length },
      { t: 'h', l: '4 · Donor, notes and outcome' },
      { n: 'Donor', l: 'Donor', t: 'select', list: 'Donor', v: visit.Donor || S.cfg.settings.DefaultDonor },
      { n: 'Notes', l: 'Notes', t: 'textarea', wide: true },
      { n: 'VisitOutcome', l: 'Visit outcome (after the session)', t: 'radio', list: 'VisitOutcome', wide: true, v: visit.VisitOutcome || '', hint: 'Leave empty if the session is not over yet: the visit stays open on Today.' },
      ...referFields(v => (P.isReferOut(v.VisitOutcome) || (isA(v) && P.isReferOut(v.Action))) && !P.visitReferral(S, d.id))
    ], (v, was) => {
      // donor, prosthesis type and outcome are single values: keep another device's change, or ask. Sessions, staff and notes are added to what is there.
      Object.assign(v, edit({ Donor: v.Donor, Phase: v.Phase, VisitOutcome: v.VisitOutcome }, was));
      const names = v.StaffNames.filter(n => v.roles.includes(role[n]));
      if (!fromTicked(v, TECH)) { v.AssessedBy = one(v, TECH); v.DoneBy = one(v, TECH); }
      if (picked(v, ['Physio']).length === 1) v.Physio = one(v, ['Physio']);
      if (v.AssessedBy && !picked(v).includes(v.AssessedBy) && !(S.cfg.staff || []).some(x => x.name === v.AssessedBy)) v.AssessedBy = '';
      const work = v.workType !== 'None' ? { WorkType: v.workType, Limbs: v.Limbs, Components: P.isMaintType(v.workType) ? [] : v.Components, DeviceSource: v.DeviceSource, Item: v.Item, CertificateArchived: v.CertificateArchived, Phase: v.Phase, DoneBy: v.DoneBy, Received: v.Received } : null;
      const r = apply(P.completeVisit(S, d.id, {
        SessionTypes: v.SessionTypes, MHPSSFormat: v.MHPSSFormat, StaffInvolved: v.roles, StaffNames: names, Phase: P.phaseOfType(v.workType) || v.Phase, Donor: v.Donor, Notes: v.Notes, work,
        VisitOutcome: v.VisitOutcome !== (S.visits.get(d.id).VisitOutcome || '') ? v.VisitOutcome : '', referral: referOf(v),
        assessment: { AssessedBy: v.AssessedBy, Physio: v.Physio, Diagnosis: v.Diagnosis, AssessOutcome: v.AssessOutcome, Action: v.Action, SurgerySinceLast: v.SurgerySinceLast, SurgeryType: v.SurgeryType, SurgeryDate: v.SurgeryDate, SurgeryLimbs: v.SurgeryLimbs,
          LimbLevels: bv.limbs.map((l, i) => ({ Limb: l.Limb, Level: v['al' + i] || '' })) }
      }), 'Visit', d.id);
      if (st.view !== 'today' && st.view !== 'ben') go('today');
      return (v.VisitOutcome && !visit.VisitOutcome ? 'Visit finished' : 'Saved') + (r.department ? ' · ' + r.department : '') + (r.assessId ? ' · assessment added' : '') + (r.workIds.length ? ' · device work added' + (r.workIds.length > 1 ? ' (' + r.workIds.length + ' rows, one per limb)' : '') : '') + (r.refId ? ' · referral saved (Pending)' : '');
    }, 'Save visit');
  },

  appt: d => {
    const bv = P.benView(S, d.id);
    openForm('New appointment', who(d.id), [
      { n: 'ApptDate', l: 'Date', t: 'date', req: true, v: P.addDays(P.today(), 7) },
      { n: 'ApptSlot', l: 'Time', t: 'radio', list: 'ApptSlot' },
      { n: 'Purpose', l: 'Purpose', t: 'radio', list: 'ApptPurpose', req: true, wide: true, v: d.purpose || '' },
      { n: 'Phase', l: 'Prosthesis type', t: 'radio', list: 'Phase', v: bv.ben.lastPhase },
      { n: 'Notes', l: 'Notes', t: 'textarea', wide: true }
    ], v => { apply(P.addAppointment(S, Object.assign({ NationalID: d.id }, v)), 'Appointment', d.id); return 'Appointment saved for ' + v.ApptDate; });
  },

  editAppt: d => {
    const ap = S.appts.get(d.id);
    const edit = editing('appts', d.id);
    openForm('Change appointment', who(ap.NationalID) + (ap.CalledAt ? '<br><span class="muted">Already called. Changing the date clears the Called tick.</span>' : ''), [
      { n: 'ApptDate', l: 'Date', t: 'date', req: true, v: ap.ApptDate },
      { n: 'ApptSlot', l: 'Time', t: 'radio', list: 'ApptSlot', v: ap.ApptSlot || '' },
      { n: 'Purpose', l: 'Purpose', t: 'radio', list: () => uniqL(lists().ApptPurpose.concat([ap.Purpose])), req: true, wide: true, v: ap.Purpose },
      { n: 'Branch', l: 'Branch', t: 'radio', list: 'Branch', v: ap.Branch || '' },
      { n: 'Phase', l: 'Prosthesis type', t: 'radio', list: 'Phase', v: ap.Phase || '' },
      { n: 'Notes', l: 'Notes', t: 'textarea', wide: true, v: ap.Notes || '' }
    ], (v, was) => { v = edit(v, was); const moved = apply(P.updateAppointment(S, d.id, v), 'Change appointment', ap.NationalID + ' ' + d.id); return moved ? 'Appointment moved to ' + v.ApptDate : 'Appointment saved'; });
  },

  work: d => {
    const bv = P.benView(S, d.id);
    openForm('Device work', who(d.id) + '<br><span class="muted">For work done during a visit, use Start visit / Record instead. This is for workshop jobs without a visit.</span>', [
      { n: 'WorkDate', l: 'Date', t: 'date', req: true, v: P.today() },
      { n: 'WorkType', l: 'Work type', t: 'radio', list: 'WorkType', req: true, wide: true },
      limbPick(bv, () => true),
      { n: 'Phase', l: 'Prosthesis type', t: 'radio', list: 'Phase', v: bv.ben.lastPhase, show: v => !P.phaseOfType(v.WorkType) },
      { n: 'DoneBy', l: 'Done by (technician)', t: 'radio', list: techList, wide: true },
      { n: 'Received', l: 'What the beneficiary received', t: 'textarea', wide: true },
      { n: 'Components', l: 'Components used (optional)', t: 'chips', list: 'Components', wide: true, show: v => !P.isMaintType(v.WorkType) },
      { n: 'DeviceSource', l: 'Device source', t: 'radio', list: 'DeviceSource', v: 'HI' },
      { n: 'Quantity', l: 'Quantity', t: 'number', v: '1' },
      { n: 'Item', l: 'Item / details' },
      { n: 'Donor', l: 'Donor', t: 'select', list: 'Donor', v: S.cfg.settings.DefaultDonor },
      { n: 'CertificateArchived', l: 'Certificate archived', t: 'check' },
      { n: 'Notes', l: 'Notes', t: 'textarea', wide: true }
    ], v => { if (P.isMaintType(v.WorkType)) v.Components = []; const r = P.addDeviceWork(S, Object.assign({ NationalID: d.id }, v)); apply(r, 'Device work', d.id); return 'Device work saved' + (r.ids.length > 1 ? ' (' + r.ids.length + ' rows, one per limb)' : ''); });
  },

  editVisit: d => {
    const v = S.visits.get(d.id);
    const edit = editing('visits', d.id);
    openForm('Edit visit', who(v.NationalID) + '<br><span class="muted">Changes are kept in the change log. A new date moves its assessment and device work too.</span>', [
      { n: 'VisitDate', l: 'Date', t: 'date', req: true, v: v.VisitDate },
      { n: 'Branch', l: 'Branch', t: 'radio', list: 'Branch', v: v.Branch || '' },
      { n: 'SessionTypes', l: 'What was done', t: 'chips', wide: true, list: () => uniqL(lists().SessionTypes.concat(P.asList(v.SessionTypes))), v: P.asList(v.SessionTypes) },
      { n: 'MHPSSFormat', l: 'MHPSS format', t: 'radio', list: 'MHPSSFormat', v: v.MHPSSFormat || 'Individual', show: x => x.SessionTypes.includes('MHPSS session') },
      { n: 'StaffNames', l: 'Staff', t: 'chips', wide: true, list: () => uniqL((S.cfg.staff || []).map(x => x.name).concat(P.asList(v.StaffNames))), v: P.asList(v.StaffNames) },
      { n: 'Phase', l: 'Prosthesis type', t: 'radio', list: 'Phase', v: v.Phase || '' },
      { n: 'Donor', l: 'Donor', t: 'select', list: () => uniqL(lists().Donor.concat(v.Donor ? [v.Donor] : [])), v: v.Donor || '' },
      { n: 'VisitOutcome', l: 'Visit outcome', t: 'radio', wide: true, list: () => uniqL(lists().VisitOutcome.concat(v.VisitOutcome ? [v.VisitOutcome] : [])), v: v.VisitOutcome || '' },
      ...referFields(x => x.VisitOutcome !== (v.VisitOutcome || '') && P.isReferOut(x.VisitOutcome) && !P.visitReferral(S, d.id)),
      { n: 'Notes', l: 'Notes', t: 'textarea', wide: true, v: v.Notes || '' }
    ], (x, was) => { const strip = o => { const c = Object.assign({}, o); ['RefOrganization', 'RefFocalPoint', 'RefReason'].forEach(k => delete c[k]); return c; }; return saveEdit(P.updateVisit(S, d.id, Object.assign(edit(strip(x), strip(was)), { referral: referOf(x) })), 'Edit visit', v.NationalID + ' ' + d.id); });
  },
  editAssess: d => {
    const a = S.assess.get(d.id);
    const b = S.bens.get(a.NationalID);
    const limbs = P.limbsOf(b);
    const lv = l => ((a.LimbLevels || []).find(x => x.Limb === l.Limb) || {}).Level || '';
    const staffOf = r => (S.cfg.staff || []).filter(x => x.role === r).map(x => x.name);
    const edit = editing('assess', d.id, x => Object.assign(x, { LimbLevels: limbs.map((l, i) => ({ Limb: l.Limb, Level: x['al' + i] || '' })).filter(l => l.Level) }));
    openForm('Edit assessment', who(a.NationalID) + ' · ' + esc(a.AssessDate) + '<br><span class="muted">Changes are kept in the change log.</span>', [
      { n: 'AssessedBy', l: 'Assessed by', t: 'radio', wide: true, list: () => uniqL((S.cfg.staff || []).filter(x => x.role !== 'Physio' && x.role !== 'MHPSS').map(x => x.name).concat(a.AssessedBy ? [a.AssessedBy] : [])), v: a.AssessedBy || '' },
      { n: 'Physio', l: 'Physio who saw them', t: 'radio', list: () => uniqL(staffOf('Physio').concat(a.Physio ? [a.Physio] : [])), v: a.Physio || '' },
      { n: 'Diagnosis', l: 'Diagnosis (التشخيص)', t: 'textarea', wide: true, v: a.Diagnosis || '' },
      { n: 'AssessOutcome', l: 'Assessment outcome', t: 'select', list: 'AssessOutcome', v: a.AssessOutcome || '' },
      { n: 'Action', l: 'Action (decision)', t: 'select', list: 'AssessAction', req: true, v: a.Action || '' },
      { n: 'SurgerySinceLast', l: 'Surgery since last assessment?', t: 'radio', list: 'YesNo', v: a.SurgerySinceLast || '' },
      { n: 'SurgeryType', l: 'Surgery type', t: 'select', list: 'SurgeryType', v: a.SurgeryType || '', show: x => x.SurgerySinceLast === 'Yes' },
      { n: 'SurgeryDate', l: 'Surgery date', t: 'date', v: a.SurgeryDate || '', show: x => x.SurgerySinceLast === 'Yes' },
      { n: 'SurgeryLimbs', l: 'Which limb had the surgery?', t: 'chips', wide: true, list: limbs.map(l => l.Limb), v: P.asList(a.SurgeryLimbs), show: x => x.SurgerySinceLast === 'Yes' && limbs.length > 1 },
      ...limbs.map((l, i) => ({ n: 'al' + i, l: l.Limb + ' · level', t: 'select', list: () => P.levelList(S, l.Limb), v: lv(l) })),
      { n: 'Notes', l: 'Notes', t: 'textarea', wide: true, v: a.Notes || '' }
    ], (x, was) => saveEdit(P.updateAssessment(S, d.id, edit(x, was)), 'Edit assessment', a.NationalID + ' ' + d.id));
  },
  editPastAppt: d => {
    const ap = S.appts.get(d.id);
    const edit = editing('appts', d.id);
    openForm('Edit appointment', who(ap.NationalID) + ' · ' + esc(ap.ApptDate) + ' · ' + esc(ap.Status) + '<br><span class="muted">Attended needs a visit on that date. To plan another appointment, use Book appointment.</span>', [
      { n: 'ApptDate', l: 'Date', t: 'date', req: true, v: ap.ApptDate },
      { n: 'Purpose', l: 'Purpose', t: 'radio', wide: true, list: () => uniqL(lists().ApptPurpose.concat([ap.Purpose])), v: ap.Purpose },
      { n: 'ApptSlot', l: 'Time', t: 'radio', list: 'ApptSlot', v: ap.ApptSlot || '' },
      { n: 'Status', l: 'Status', t: 'radio', wide: true, list: ['Scheduled', 'Attended', 'No-show', 'Cancelled'], v: ap.Status },
      { n: 'Branch', l: 'Branch', t: 'radio', list: 'Branch', v: ap.Branch || '' },
      { n: 'Phase', l: 'Prosthesis type', t: 'radio', list: 'Phase', v: ap.Phase || '' },
      { n: 'Notes', l: 'Notes', t: 'textarea', wide: true, v: ap.Notes || '' }
    ], (x, was) => saveEdit(P.updatePastAppointment(S, d.id, edit(x, was)), 'Edit appointment', ap.NationalID + ' ' + d.id));
  },
  editDoc: d => {
    const r = S.docs.get(d.id);
    const edit = editing('docs', d.id);
    openForm('Edit document', who(r.NationalID), [
      { n: 'DocType', l: 'Type', t: 'radio', list: 'DocType', req: true, v: r.DocType },
      { n: 'DocDate', l: 'Date', t: 'date', v: r.DocDate },
      { n: 'FileName', l: 'Name', v: r.FileName || '' },
      { n: 'FileURL', l: 'Link', req: true, wide: true, v: r.FileURL || '' },
      { n: 'Notes', l: 'Notes', t: 'textarea', wide: true, v: r.Notes || '' }
    ], (x, was) => saveEdit(P.updateDocument(S, d.id, edit(x, was)), 'Edit document', r.NationalID + ' ' + d.id));
  },
  editClosure: d => {
    const r = S.closures.get(d.id);
    const edit = editing('closures', d.id);
    openForm('Edit discharge', who(r.NationalID), [
      { n: 'ClosureDate', l: 'Date', t: 'date', req: true, v: r.ClosureDate },
      { n: 'Branch', l: 'Branch (where it was made)', t: 'radio', list: 'Branch', v: P.branchOf(S, 'closures', r) },
      { n: 'Reason', l: 'Reason', t: 'radio', list: 'ClosureReason', req: true, wide: true, v: r.Reason },
      { n: 'Notes', l: 'Notes', t: 'textarea', wide: true, v: r.Notes || '' }
    ], (x, was) => saveEdit(P.updateClosure(S, d.id, edit(x, was)), 'Edit discharge', r.NationalID + ' ' + d.id));
  },
  editWork: d => {
    const w = S.work.get(d.id);
    const bv = P.benView(S, w.NationalID);
    const edit = editing('work', d.id);
    openForm('Edit device work', who(w.NationalID) + `<br><span class="muted">One row = one limb. Changes are kept in the change log.</span>`, [
      { n: 'WorkDate', l: 'Date', t: 'date', req: true, v: w.WorkDate },
      { n: 'WorkType', l: 'Work type', t: 'radio', list: () => uniqL(lists().WorkType.concat([w.WorkType])), req: true, wide: true, v: w.WorkType },
      { n: 'Limb', l: 'For which limb', t: 'radio', list: () => uniqL(bv.limbs.map(l => l.Limb).concat(w.Limb ? [w.Limb] : [])), wide: true, v: w.Limb || '', show: () => bv.limbs.length > 0 || !!w.Limb },
      { n: 'Phase', l: 'Prosthesis type', t: 'radio', list: 'Phase', v: w.Phase || '', show: v => !P.phaseOfType(v.WorkType) },
      { n: 'DoneBy', l: 'Done by (technician)', t: 'radio', list: () => uniqL(techList().concat(w.DoneBy ? [w.DoneBy] : [])), wide: true, v: w.DoneBy || '' },
      { n: 'Received', l: 'What the beneficiary received', t: 'textarea', wide: true, v: w.Received || '' },
      { n: 'Components', l: 'Components used (optional)', t: 'chips', list: 'Components', wide: true, v: P.asList(w.Components), show: v => !P.isMaintType(v.WorkType) },
      { n: 'DeviceSource', l: 'Device source', t: 'radio', list: 'DeviceSource', v: w.DeviceSource || 'HI' },
      { n: 'Branch', l: 'Branch', t: 'radio', list: 'Branch', v: w.Branch || '' },
      { n: 'Donor', l: 'Donor', t: 'select', list: () => uniqL(lists().Donor.concat(w.Donor ? [w.Donor] : [])), v: w.Donor || '' },
      { n: 'Item', l: 'Item / details', v: w.Item || '' },
      { n: 'CertificateArchived', l: 'Certificate archived', t: 'check', v: w.CertificateArchived === true },
      { n: 'Notes', l: 'Notes', t: 'textarea', wide: true, v: w.Notes || '' }
    ], (v, was) => {
      v = edit(v, was);
      if (P.isMaintType(v.WorkType)) v.Components = [];
      return saveEdit(P.updateDeviceWork(S, d.id, v), 'Edit device work', w.NationalID + ' ' + d.id);
    });
  },

  ref: d => openForm('New referral', who(d.id) + '<br><span class="muted">Saved as Pending. Set the outcome later in Referrals.</span>', [
    { n: 'RefDate', l: 'Date', t: 'date', req: true, v: P.today() },
    { n: 'Direction', l: 'Direction', t: 'radio', list: 'RefDirection', req: true },
    { n: 'Organization', l: 'Organization (from / to)', t: 'select', list: 'RefOrganization', req: true },
    { n: 'FocalPoint', l: 'Focal point' },
    { n: 'Reason', l: 'Reason', t: 'textarea', wide: true },
    { n: 'Notes', l: 'Notes', t: 'textarea', wide: true }
  ], v => { apply(P.addReferral(S, Object.assign({ NationalID: d.id, Branch: st.branch || undefined }, v)), 'Referral', d.id); return 'Referral saved (Pending)'; }),

  refFromVisit: d => {
    const v = S.visits.get(d.id);
    openForm('Add referral', who(v.NationalID) + ` · visit ${esc(v.VisitDate)}<br><span class="muted">Saved as Pending, Direction Out, dated the visit day.</span>`, referFields(), x => {
      apply(P.addReferral(S, { NationalID: v.NationalID, RefDate: v.VisitDate, Branch: v.Branch || undefined, Direction: 'Out', Organization: x.RefOrganization, FocalPoint: x.RefFocalPoint, Reason: x.RefReason || v.VisitOutcome, LinkedVisitID: v.VisitID }), 'Referral', v.NationalID);
      return 'Referral saved (Pending)';
    });
  },
  refOutcome: d => {
    const r = S.refs.get(d.id);
    const edit = editing('refs', d.id);
    openForm('Referral outcome', who(r.NationalID) + ` · ${esc(r.Direction)} · ${esc(r.Organization)} · ${esc(r.RefDate)}`, [
      { n: 'Outcome', l: 'Outcome', t: 'radio', list: () => lists().RefOutcome.filter(x => x !== 'Pending'), req: true },
      { n: 'OutcomeDate', l: 'Outcome date', t: 'date', v: P.today() },
      { n: 'InSurveyCTO', l: 'Entered in SurveyCTO?', t: 'radio', list: 'YesNo', show: v => v.Outcome === 'Successful' },
      { n: 'Notes', l: 'Notes', t: 'textarea', wide: true }
    ], (v, was) => { edit({ Outcome: v.Outcome }, was); apply(P.setReferralOutcome(S, d.id, v), 'Referral outcome', d.id); return 'Outcome saved'; });
  },

  close: d => openForm('Discharge', who(d.id) + '<br><span class="muted">This ends their current case. If they come back later (repair, maintenance, new prosthesis), a new case starts; earlier cases stay in the history.</span>', [
    { n: 'ClosureDate', l: 'Date', t: 'date', req: true, v: P.today() },
    { n: 'Reason', l: 'Reason', t: 'radio', list: 'ClosureReason', req: true, wide: true },
    { n: 'Notes', l: 'Notes', t: 'textarea', wide: true }
  ], v => { apply(P.addClosure(S, Object.assign({ NationalID: d.id, Branch: st.branch || undefined }, v)), 'Discharge', d.id); return 'Discharged'; }, 'Discharge'),

  doc: d => openForm('Add document', who(d.id) + '<br><span class="muted">Put the file in Google Drive, then paste its link here.</span>', [
    { n: 'DocType', l: 'Type', t: 'radio', list: 'DocType', req: true },
    { n: 'DocDate', l: 'Date', t: 'date', v: P.today() },
    { n: 'FileName', l: 'Name' },
    { n: 'FileURL', l: 'Link', req: true, wide: true },
    { n: 'Notes', l: 'Notes', t: 'textarea', wide: true }
  ], v => { apply(P.addDocument(S, Object.assign({ NationalID: d.id }, v)), 'Document', d.id); return 'Document saved'; }),

  fixId: d => openForm('Correct National ID', who(d.id) + '<br><span class="muted">All visits, appointments, device work and referrals move to the new ID.</span>', [
    { n: 'newId', l: 'Correct National ID', req: true, hint: v => v.newId && v.newId.length === 9 ? (P.validId(v.newId) ? '✓ ID is correct' : '✗ Not correct') : '' }
  ], v => { const nid = apply(P.correctId(S, d.id, v.newId), 'Correct ID', d.id + ' → ' + v.newId); go('ben', { benId: nid }); return 'ID changed to ' + nid; }, 'Change ID'),

  void: d => openForm('Void ' + (P.EVENTS[d.k] || {}).label, `${esc(d.id)}<br><span class="muted">Nothing is deleted. The row stays, marked Voided, and is left out of reports. You can undo it from the person's history.${d.k === 'visits' ? ' Its assessment and device work are voided too.' : ''}</span>`,
    [{ n: 'reason', l: 'Reason', req: true, wide: true }],
    v => { apply(P.voidRow(S, d.k, d.id, v.reason), 'Void', d.k + ' ' + d.id + ': ' + v.reason); return 'Voided'; }, 'Void'),

  restore: d => openForm('Undo void · ' + (P.EVENTS[d.k] || {}).label, `${esc(d.id)}<br><span class="muted">It counts in the reports again.${d.k === 'visits' ? ' The assessment and device work voided with it come back too.' : ''}</span>`, [],
    () => { apply(P.restoreRow(S, d.k, d.id), 'Undo void', d.k + ' ' + d.id); return 'Restored'; }, 'Undo void'),

  runReport: () => {
    const f = Object.fromEntries(new FormData($('#repForm')).entries());
    st.repF = f; st.rep = P.report(S, f); render();
  },
  exportReport: async () => {
    const r = st.rep;
    const rowsX = [[{ value: 'P&O report ' + r.from + ' to ' + r.to, fontWeight: 'bold' }]];
    const f = Object.entries(r.filters).filter(([k, v]) => v && k !== 'from' && k !== 'to').map(([k, v]) => k + ': ' + v).join(', ');
    if (f) rowsX.push([{ value: 'Filters: ' + f }]);
    r.sections.forEach(s => { rowsX.push([]); rowsX.push([{ value: s.title, fontWeight: 'bold' }]); s.rows.forEach(x => rowsX.push([{ value: String(x[0]) }, typeof x[1] === 'number' ? { value: x[1], type: Number } : { value: String(x[1]) }])); if (s.note) rowsX.push([{ value: s.note }]); });
    await downloadXlsx([{ sheet: 'Report', data: rowsX, columns: [{ width: 55 }, { width: 30 }] }], 'P&O report ' + r.from + ' to ' + r.to + '.xlsx');
  },
  exportAll: async () => {
    const sheets = Object.keys(P.EXPORT_COLUMNS).map(k => {
      const cols = P.EXPORT_COLUMNS[k];
      const data = [cols.map(c => ({ value: c, fontWeight: 'bold' }))].concat(P.exportRows(S, k).map(r => cols.map(c => {
        const v = r[c]; if (v === undefined || v === null || v === '') return null;
        return typeof v === 'number' ? { value: v, type: Number } : { value: typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : String(v) };
      })));
      return { sheet: P.EXPORT_NAMES[k], data, stickyRowsCount: 1 };
    });
    await downloadXlsx(sheets, 'P&O data ' + P.today() + '.xlsx');
  },

  saveStaff: () => {
    const b = $('#staffTxt');
    const staff = boxText(b, staffText(), 'Staff').split('\n').map(l => l.split('|').map(x => x.trim())).filter(p => p[0]).map(p => ({ name: p[0], role: p[1] || '' }));
    const bad = staff.filter(s => !lists().Roles.includes(s.role));
    if (bad.length) throw new P.UserError('Unknown role for: ' + bad.map(s => s.name).join(', ') + '. Use one of: ' + lists().Roles.join(', '));
    P.noCommas('Staff', staff.map(s => s.name));
    saveSet({ staff }, [b]); toast('Staff saved');
  },
  saveTypes: () => {
    const b = $('#typesTxt');
    const pairs = boxText(b, typesText(), 'Session types').split('\n').map(l => l.split('|').map(x => x.trim())).filter(p => p[0]);
    const bad = pairs.filter(p => !['P&O', 'Rehabilitation', 'MHPSS'].includes(p[1]));
    if (bad.length) throw new P.UserError('Department must be P&O, Rehabilitation or MHPSS for: ' + bad.map(p => p[0]).join(', '));
    P.noCommas('SessionTypes', pairs.map(p => p[0]));
    const L = Object.assign({}, lists(), { SessionTypes: pairs.map(p => p[0]) });
    saveSet({ lists: L, deptMap: Object.fromEntries(pairs) }, [b]); toast('Session types saved');
  },
  saveLists: () => {
    const L = Object.assign({}, lists());
    const typed = [...document.querySelectorAll('[data-list]')].filter(dirty); // only the lists that were typed in
    typed.forEach(t => { const k = t.dataset.list; L[k] = uniqL(boxText(t, listText(k), t.parentNode.firstChild.textContent).split('\n').map(x => x.trim()).filter(Boolean)); P.noCommas(k, L[k]); });
    if (!L.Branch.length) throw new P.UserError('Keep at least one branch.');
    saveSet({ lists: L }, typed); fillBranch(); toast('Lists saved');
  },
  saveSettings: () => {
    saveSet({ settings: { FlagDays: Number($('#setFlag').value) || 30, ChildAgeUnder: Number($('#setChild').value) || 18, DefaultDonor: $('#setDonor').value, DefaultCenter: $('#setCenter').value } }, ['#setFlag', '#setChild', '#setDonor', '#setCenter'].map(x => $(x)));
    toast('Saved');
  },
  saveEmails: () => {
    const e = uniqL($('#emailsTxt').value.split(/[\s,;]+/).map(x => x.trim().toLowerCase()).filter(x => x.includes('@')));
    if (!e.length) throw new P.UserError('Write at least one email.');
    toast('Saving users…');
    const b = $('#emailsTxt'); const sent = b.value;
    DB.saveAccess(e).then(() => { b.defaultValue = sent; toast('Users saved: ' + e.length + ' email(s). They can sign in now.'); })
      .catch(err => toast(err.code === 'permission-denied' ? 'Not saved: only the admin (the email in the Firebase rules) can change users.' : 'Not saved: ' + (err.code || err.message), true));
  }
};
document.addEventListener('input', e => {
  if (e.target.id === 'q') { st.q = e.target.value; render(); }
  if (e.target.id === 'gq') { st.q = e.target.value; if (st.view !== 'people') go('people'); else render(); }
});
// Detailed report: remember the choices, so a change from another device does not reset them
document.addEventListener('change', e => { const f = e.target.closest('#repForm'); if (f) st.repF = Object.fromEntries(new FormData(f).entries()); });
document.addEventListener('submit', e => e.preventDefault());
// filter rows: any change redraws the list
document.addEventListener('change', e => {
  const row = e.target.closest('.frow'); const k = e.target.dataset.k;
  if (!row || !k) return;
  const f = row.dataset.f, v = e.target.value;
  if (k === 'branch') { st.branch = v; localStorage.setItem('po.branch', v); fillBranch(); }
  else if (f === 'calls') st.callDay = v;
  else if (f === 'df') st.df = Object.assign({}, st.df, { [k]: v });
  else st[f] = Object.assign({}, st[f], { [k]: v });
  if (f === 'ns') st.lim.ns = 20;
  run(render);
});
// fill the users box when Settings opens
new MutationObserver(() => {
  const t = $('#emailsTxt');
  if (t && !t.dataset.loaded) { t.dataset.loaded = '1'; const un = DB.watchAccess(list => { t.placeholder = list === null ? 'Only the admin can see this list.' : 'one email per line'; if (list) t.defaultValue = list.join('\n'); un && un(); }); }
}).observe($('#main'), { childList: true });

/** One list → Excel (the rows as shown on screen, with the filters applied). */
async function xlList(name, list, totals) {
  const cols = list.length ? Object.keys(list[0]) : ['(empty)'];
  const data = [cols.map(c => ({ value: c, fontWeight: 'bold' }))].concat(list.map(r => cols.map(c => { const v = r[c]; return v === undefined || v === null || v === '' ? null : typeof v === 'number' ? { value: v, type: Number } : { value: String(v) }; })));
  const sheets = [{ sheet: name.slice(0, 30), data, stickyRowsCount: 1 }];
  if (totals) sheets.push({ sheet: 'Totals', data: totals.map(r => [{ value: r[0] }, { value: r[1], type: Number }]), columns: [{ width: 40 }, { width: 12 }] });
  await downloadXlsx(sheets, 'P&O ' + name + ' ' + P.today() + '.xlsx');
}
async function downloadXlsx(sheets, name) {
  const { default: writeXlsxFile } = await import('write-excel-file/universal-single-thread');
  const blob = await writeXlsxFile(sheets).toBlob();
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  toast('Downloaded ' + name);
}

/* ───────────── Offline app (service worker) ───────────── */
function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  // when the new version takes over, reload once to show it
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!reloading) { reloading = true; location.reload(); } });
  navigator.serviceWorker.register('sw.js').then(reg => {
    registerSW.reg = reg;
    if (reg.waiting && navigator.serviceWorker.controller) $('#update').hidden = false;
    // look for a new version when the app comes back to the screen, and every 30 minutes
    const check = () => reg.update().catch(() => {});
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
    setInterval(check, 30 * 60 * 1000);
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w && w.addEventListener('statechange', () => {
        if (w.state === 'installed' && navigator.serviceWorker.controller) $('#update').hidden = false;
      });
    });
  }).catch(() => {});
}
ACT.reload = () => {
  const w = registerSW.reg && registerSW.reg.waiting;
  if (w) { w.postMessage('skipWaiting'); setTimeout(() => location.reload(), 3000); } // reload comes from controllerchange; 3 s fallback
  else location.reload();
};

boot();
