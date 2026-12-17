import * as P from './logic.js';
import * as DB from './db.js';

const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const S = DB.store;
const lists = () => S.cfg.lists;
const st = { view: 'today', benId: null, q: '', branch: localStorage.getItem('po.branch') || '',
  statusFilter: '', flaggedOnly: false, rep: null, repF: null, hist: 'All' };

/* ───────────── Start ───────────── */
function boot() {
  $('#ver').textContent = 'v' + P.APP_VERSION;
  if (!DB.init()) return screen('setup');
  screen('loading');
  DB.watchUser(u => {
    if (!u) { DB.stop(); return screen('login'); }
    DB.start(() => screen('denied'));
    screen('app');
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
  e.preventDefault();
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
  return { refs, incomplete, missed, notSeen, coming, sum, total: refs.length + incomplete.length + missed.length + notSeen.length };
}
function render() {
  if (!DB.sync.loaded) return;
  document.querySelectorAll('#nav [data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === st.view || (st.view === 'ben' && b.dataset.view === 'people')));
  $('.gear').classList.toggle('on', st.view === 'settings');
  // No-show: days passed without arrival (once per day per device)
  const t = P.today();
  if (localStorage.getItem('po.noshow') !== t) { localStorage.setItem('po.noshow', t); const w = P.noShowWrites(S); if (w.length) DB.save(w, 'No-show', w.length + ' appointment(s)'); }
  st.fu = followUp();
  const fc = $('#fuCount'); fc.hidden = !st.fu.total; fc.textContent = st.fu.total;
  const v = VIEWS[st.view] || VIEWS.today;
  $('#main').innerHTML = v();
  if (st.view === 'people' && document.activeElement !== $('#gq')) { const q = $('#q'); if (q && !('ontouchstart' in window)) { q.focus(); q.setSelectionRange(q.value.length, q.value.length); } }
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
    const n = (k, l) => `<div class="card"><b>${k}</b><span>${l}</span></div>`;
    return `<div class="row between head"><div><h2>Today · ${esc(branchName())} · ${esc(day)}</h2>
      <p class="muted small">Someone came without an appointment? Press <b>+ New visit</b> at the top.</p></div>
      <div class="cards">${n(d.queue.length, 'Waiting now')}${n(d.expected.length, 'Still expected')}${n(d.done.length, 'Done today')}</div></div>
    <section><h3>Waiting now <span class="n">${d.queue.length}</span></h3>
    ${table(['Arrived', 'Name', 'Came for', ''], d.queue.map(r => `<tr><td>${esc(r.Arrived)}</td><td>${nameLink(r.NationalID, r.FullName)}</td><td>${r.Booked === 'Booked' ? chip('Appointment' + (S.appts.get(r.LinkedApptID) ? ' · ' + S.appts.get(r.LinkedApptID).Purpose : ''), 'blue') : chip('Walk-in')}</td>
      <td class="acts"><button class="primary" data-act="tick" data-id="${r.VisitID}">Record</button> <button class="link" data-act="void" data-k="visits" data-id="${r.VisitID}" title="Remove this arrival (added by mistake)">remove</button></td></tr>`), 'Nobody waiting.')}</section>
    <section><h3>Expected today <span class="n">${d.expected.length}</span> <span class="muted small">Check in moves them to Waiting now</span></h3>
    ${table(['Time', 'Name', 'Phone', 'Purpose', ''], d.expected.map(r => `<tr><td>${esc(r.ApptSlot)}</td><td>${nameLink(r.NationalID, r.FullName)}</td><td>${esc(r.Phone)}</td><td>${esc(r.Purpose)}</td>
      <td class="acts"><button class="primary" data-act="arrived" data-id="${r.ApptID}">Check in</button> <button data-act="cancelAppt" data-id="${r.ApptID}">Cancel</button></td></tr>`), 'No more appointments today.')}</section>
    <section><h3>Done today <span class="n">${d.done.length}</span></h3>
    ${table(['Arrived', 'Name', 'What was done', 'Staff', ''], d.done.map(r => `<tr><td>${esc(r.Arrived)}</td><td>${nameLink(r.NationalID, r.FullName)}</td><td>${esc(r.Did)}</td><td>${esc(r.StaffNames)}</td>
      <td class="acts"><button data-act="tick" data-id="${r.VisitID}">Add more</button></td></tr>`), 'Nothing done yet.')}</section>`;
  },

  people() {
    const s = st.fu.sum;
    const q = st.q.trim();
    const hit = q.length >= 2 ? new Set(P.search(S, q).map(b => b.NationalID)) : null;
    const inBr = r => !st.branch || r.Branch === st.branch;
    const base = s.rows.filter(inBr);
    const counts = {}; base.forEach(r => { counts[r.CurrentStatus || 'Registered'] = (counts[r.CurrentStatus || 'Registered'] || 0) + 1; });
    const list = base.filter(r => (!hit || hit.has(r.NationalID)) && (!st.statusFilter || (r.CurrentStatus || 'Registered') === st.statusFilter) && (!st.flaggedOnly || r.Flag))
      .sort((a, b) => hit ? 0 : String(b.LastVisitDate || b.RegDate || '').localeCompare(String(a.LastVisitDate || a.RegDate || '')));
    const card = (k, n, on, act, v) => `<a href="#" class="pill${on ? ' on' : ''}" data-act="${act}" data-v="${esc(v)}"><b>${n}</b> ${esc(k)}</a>`;
    const inc = id => (S.bens.get(id) || {}).RecordStatus !== 'Complete';
    return `<div class="row between head"><h2>People · ${esc(branchName())}</h2><button data-act="register">+ New person</button></div>
    <input id="q" class="big wide" placeholder="Search: name, National ID or phone" value="${esc(st.q)}" autocomplete="off" dir="auto">
    <div class="pills">${card('All', base.length, !st.statusFilter && !st.flaggedOnly, 'statusFilter', '')}
      ${Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([k, n]) => card(k, n, st.statusFilter === k, 'statusFilter', k)).join('')}
      ${card('Not seen for ' + S.cfg.settings.FlagDays + '+ days', base.filter(r => r.Flag).length, st.flaggedOnly, 'flagged', '')}</div>
    <section><h3>${list.length} ${list.length === 1 ? 'person' : 'people'}${q.length === 1 ? ' <span class="muted small">(type at least 2 letters or digits to search)</span>' : ''}</h3>
    ${table(['Name', 'National ID', 'Phone', 'Status', 'Last visit', 'Limbs', ''], list.slice(0, 300).map(r => { const b = S.bens.get(r.NationalID) || {}; return `<tr><td>${nameLink(r.NationalID, r.FullName)}</td>
      <td>${esc(r.NationalID)} ${P.isTempId(r.NationalID) ? chip('temporary ID', 'warn') : ''}</td><td>${esc(b.Phone)}</td>
      <td>${chip(r.CurrentStatus || 'Registered', r.Active === 'Yes' ? 'green' : '')} ${inc(r.NationalID) ? chip('incomplete', 'warn') : ''}</td>
      <td>${esc(r.LastVisitDate || '—')} ${r.Flag ? chip(r.DaysSinceLastVisit + ' days', 'warn') : ''}</td><td class="small">${esc(r.Limbs)}</td>
      <td class="acts"><button class="primary" data-act="walkin" data-id="${esc(r.NationalID)}">Start visit</button></td></tr>`; }),
      q.length >= 2 ? 'Nobody found. Check the spelling, or press + New person.' : 'Nobody here.')}
    ${list.length > 300 ? '<p class="muted small">Showing the first 300. Search or pick a status to narrow the list.</p>' : ''}</section>`;
  },

  followup() {
    const f = st.fu;
    const box = (title, n, note, inner) => `<section><h3>${title} <span class="n">${n}</span></h3><p class="muted small">${note}</p>${inner}</section>`;
    return `<h2>Follow-up · ${esc(branchName())}</h2><p class="muted">Everything that needs a call or a fix. The number on the tab is the total.</p>
    <div class="two">
    ${box('Pending referrals', f.refs.length, 'Oldest first. Review with the referral officer.', table(['Days waiting', 'Name', 'Direction', 'Organization', ''], f.refs.map(r => `<tr><td><b>${r.DaysWaiting}</b></td><td>${nameLink(r.NationalID, r.FullName)}</td><td>${esc(r.Direction)}</td><td>${esc(r.Organization)}</td>
      <td class="acts"><button class="primary" data-act="refOutcome" data-id="${r.RefID}">Set outcome</button></td></tr>`), 'No pending referrals.'))}
    ${box('Missing information', f.incomplete.length, 'Registered quickly, details still needed.', table(['Registered', 'Name', 'Missing', ''], f.incomplete.map(r => `<tr><td>${esc(r.RegDate)}</td><td>${nameLink(r.NationalID, r.FullName)} ${r.temp ? chip('temporary ID', 'warn') : ''}</td><td class="small">${esc(miss(r.missing))}</td>
      <td class="acts"><button data-act="editBen" data-id="${esc(r.NationalID)}">Complete</button></td></tr>`), 'All records complete.'))}
    ${box('Missed appointments', f.missed.length, 'Did not come in the last 30 days and not booked again. Call and book again.', table(['Was due', 'Name', 'Phone', 'Purpose', ''], f.missed.map(a => `<tr><td>${esc(a.ApptDate)}</td><td>${nameLink(a.NationalID, a.FullName)}</td><td>${esc(a.Phone)}</td><td>${esc(a.Purpose)}</td>
      <td class="acts"><button class="primary" data-act="appt" data-id="${esc(a.NationalID)}">Book again</button></td></tr>`), 'No missed appointments.'))}
    ${box('Not seen for a long time', f.notSeen.length, 'Active people with no visit for more than ' + esc(S.cfg.settings.FlagDays) + ' days.', table(['Last visit', 'Name', 'Status', 'Phone'], f.notSeen.slice(0, 200).map(r => `<tr><td>${esc(r.LastVisitDate)} <span class="muted small">(${esc(r.DaysSinceLastVisit)} days)</span></td><td>${nameLink(r.NationalID, r.FullName)}</td><td>${chip(r.CurrentStatus)}</td><td>${esc((S.bens.get(r.NationalID) || {}).Phone)}</td></tr>`), 'Nobody.'))}
    </div>
    ${box('Coming appointments', f.coming.length, 'Next 7 days.', table(['Date', 'Time', 'Name', 'Purpose', ''], f.coming.map(a => `<tr><td>${esc(a.ApptDate)}</td><td>${esc(a.ApptSlot)}</td><td>${nameLink(a.NationalID, a.FullName)}</td><td>${esc(a.Purpose)}</td>
      <td class="acts"><button data-act="cancelAppt" data-id="${a.ApptID}">Cancel</button></td></tr>`), 'No appointments in the next 7 days.'))}`;
  },

  ben() {
    let d;
    try { d = P.benView(S, st.benId); } catch (e) { return `<p>Person not found.</p>`; }
    const b = d.ben, s = d.status, id = b.NationalID;
    const live = r => P.isLive(r) && r.Status !== 'Cancelled';
    const info = [['Phone', [b.Phone, b.Phone2].filter(Boolean).join(' / ')], ['Address', b.Address], ['Branch', b.Branch], ['Registered', b.RegDate],
      ['Gender', b.Gender], ['Date of birth', b.DateOfBirth || (b.BirthYear ? b.BirthYear + ' (year only)' : '')], ['Age now', b.AgeNow === '' ? '' : b.AgeNow + ' (' + b.AgeGroupNow + ')'],
      ['Referral source', b.ReferralSource], ['SurveyCTO general assessment', b.GeneralAssessmentInSurveyCTO], ['Assigned physio', b.AssignedPhysio], ['Notes', b.Notes]];
    const next = d.appointments.filter(a => a.Status === 'Scheduled' && a.ApptDate >= P.today()).sort((x, y) => (x.ApptDate + x.ApptSlot).localeCompare(y.ApptDate + y.ApptSlot))[0];
    // one history list, newest first
    const H = [];
    const add = (kind, k, r, date, text, by, extra) => H.push({ kind, k, r, date: date || '', at: r.CreatedAt || '', text, by, extra: extra || '' });
    d.visits.forEach(r => add('Visits', 'visits', r, r.VisitDate, (r.SessionTypes || '(nothing ticked yet)') + (r.MHPSSFormat ? ' · MHPSS ' + r.MHPSSFormat : ''), [r.StaffNames, r.Phase, r.Donor && 'Donor ' + r.Donor, r.LinkedApptID ? 'Booked' : 'Walk-in'].filter(Boolean).join(' · ')));
    d.deviceWork.forEach(r => add('Devices', 'work', r, r.WorkDate, [r.Limb && [r.Limb, r.LimbLevel].filter(Boolean).join(' '), r.WorkType, r.Phase].filter(Boolean).join(' · '), [r.DeviceSource, r.Components, r.Donor && 'Donor ' + r.Donor, r.CertificateArchived ? 'certificate archived' : ''].filter(Boolean).join(' · ')));
    d.assessments.forEach(r => add('Assessments', 'assess', r, r.AssessDate, [r.AssessNo ? '#' + r.AssessNo : '', r.AssessOutcome, r.Action].filter(Boolean).join(' · '), [r.AssessedBy, [r.SurgerySinceLast === 'Yes' ? 'surgery' : '', r.SurgeryType, r.SurgeryLimbs, r.SurgeryDate].filter(Boolean).join(' '), r.CurrentAmputationLevel].filter(Boolean).join(' · ')));
    d.appointments.forEach(r => add('Appointments', null, r, r.ApptDate, [r.ApptSlot, r.Purpose].filter(Boolean).join(' · '), r.Status, r.Status === 'Scheduled' ? `<button data-act="cancelAppt" data-id="${r.ApptID}">Cancel</button>` : ''));
    d.referrals.forEach(r => add('Referrals', 'refs', r, r.RefDate, [r.Direction, r.Organization, r.Outcome].filter(Boolean).join(' · '), r.FocalPoint, r.Outcome === 'Pending' && P.isLive(r) ? `<button data-act="refOutcome" data-id="${r.RefID}">Set outcome</button>` : ''));
    d.documents.forEach(r => add('Documents', 'docs', r, r.DocDate, `<a href="${esc(r.FileURL)}" target="_blank" rel="noopener">${esc(r.FileName || r.DocType || 'Open')}</a>`, r.DocType, '', true));
    d.closures.forEach(r => add('Closed', 'closures', r, r.ClosureDate, 'Case closed · ' + (r.Reason || ''), r.Notes));
    H.sort((x, y) => (y.date + y.at).localeCompare(x.date + x.at));
    const kinds = ['All', 'Visits', 'Devices', 'Assessments', 'Appointments', 'Referrals', 'Documents'];
    const KC = { Visits: 'green', Devices: 'blue', Assessments: 'warn', Appointments: 'blue', Referrals: '', Documents: '', Closed: 'bad' };
    const one = { Visits: 'Visit', Devices: 'Device', Assessments: 'Assessment', Appointments: 'Appointment', Referrals: 'Referral', Documents: 'Document', Closed: 'Closed' };
    const shown = H.filter(h => st.hist === 'All' || h.kind === st.hist);
    const row = h => `<div class="ev${live(h.r) ? '' : ' voided'}"><div class="evd">${esc(h.date)}</div>
      <div class="evb"><div>${chip(one[h.kind], KC[h.kind])} <b>${h.kind === 'Documents' ? h.text : esc(h.text)}</b> ${live(h.r) ? '' : chip(h.r.Status === 'Cancelled' ? 'cancelled' : 'voided', 'bad')}</div>${h.by ? `<span class="muted small">${esc(h.by)}</span>` : ''}</div>
      <div class="eva">${h.extra}${h.k && P.isLive(h.r) ? ` <button class="link" data-act="void" data-k="${h.k}" data-id="${h.r[P.EVENTS[h.k].id]}" title="Entered by mistake? Void it">void</button>` : ''}</div></div>`;
    return `<div class="row between head"><div><a href="#" data-act="back" class="small">← Back</a><h2><span dir="auto">${esc(b.FullName)}</span></h2>
      <div class="muted">ID ${esc(id)} ${P.isTempId(id) ? chip('temporary ID', 'warn') : ''} · ${chip(s.CurrentStatus || 'Registered')} ${s.Active === 'Yes' ? chip('active', 'green') : chip('not active')} ${b.AgeGroupNow ? chip(b.AgeGroupNow, 'blue') : ''} ${s.Flag ? chip(s.Flag, 'warn') : ''}
      · last visit ${esc(s.LastVisitDate || '—')}</div></div>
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
          <button class="danger" data-act="close" data-id="${esc(id)}">Close case</button>
        </div></details>
      </div></div>
    ${b.missing.length ? `<div class="note warn">Missing: ${esc(miss(b.missing))}. <a href="#" data-act="editBen" data-id="${esc(id)}">Complete now</a></div>` : ''}
    ${next ? `<div class="note blue">Next appointment: <b>${esc(next.ApptDate)}${next.ApptSlot ? ', ' + esc(next.ApptSlot) : ''} · ${esc(next.Purpose)}</b></div>` : ''}
    <div class="split"><div class="side">
      <section><h3>Limbs <span class="n">${d.limbs.length}</span> <span class="muted small">${esc(P.limbGroup(d.limbs))}</span></h3>
      ${d.limbs.length ? d.limbs.map(l => `<div class="limb"><div class="row between"><b>${esc(l.Limb)}</b>${chip(l.Condition)}</div>
        <div>${l.LevelChangedOn ? `<b>${esc(l.LevelNow)}</b> <span class="muted small">since ${esc(l.LevelChangedOn)} (was ${esc(l.Level)})</span>` : esc(l.LevelNow || l.Level || 'Level not set')}</div>
        <div class="muted small" dir="auto">${esc([l.Cause, l.AmputationDate, l.HospitalName].filter(Boolean).join(' · '))}</div></div>`).join('')
        : `<p class="muted">No limbs recorded yet. <a href="#" data-act="editBen" data-id="${esc(id)}">Add them</a></p>`}</section>
      <section><div class="row between"><h3>Details</h3><a href="#" data-act="editBen" data-id="${esc(id)}" class="small">Edit</a></div>
      <div class="kv">${info.filter(([, v]) => v).map(([k, v]) => `<div><span class="muted small">${esc(k)}</span><br><b dir="auto">${esc(v)}</b></div>`).join('')}</div></section>
    </div><div class="maincol">
      <section><h3>History</h3>
      <div class="pills">${kinds.map(k => `<a href="#" class="pill${st.hist === k ? ' on' : ''}" data-act="hist" data-v="${k}">${k}</a>`).join('')}</div>
      ${shown.length ? shown.map(row).join('') : '<p class="muted">Nothing here yet.</p>'}</section>
    </div></div>`;
  },

  reports() {
    const f = st.repF || { from: P.today().slice(0, 8) + '01', to: P.today(), branch: st.branch };
    const opt = (name, list, label) => `<label>${label}<select name="${name}"><option value="">All</option>${list.map(x => `<option${f[name] === x ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></label>`;
    const t = P.today(), m0 = t.slice(0, 8) + '01', pm = P.addDays(m0, -1);
    const rng = (l, a, b) => `<button data-act="repRange" data-from="${a}" data-to="${b}"${f.from === a && f.to === b ? ' class="on"' : ''}>${l}</button>`;
    return `<h2>Reports</h2>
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
    const editable = ['Branch', 'Donor', 'Phase', 'Components', 'Limb', 'Condition', 'LegLevel', 'ArmLevel', 'ReferralSource', 'RefOrganization', 'ApptPurpose', 'ApptSlot', 'WorkType', 'DeviceSource',
      'AssessAction', 'AssessOutcome', 'SurgeryType', 'ClosureReason', 'DocType', 'MHPSSFormat', 'Roles', 'Center'];
    return `<h2>Settings</h2>
    <section><h3>Backup and export</h3><p>Download all data as one Excel file (one sheet per table). Do this every week and keep the file safe.</p>
      <button class="primary" data-act="exportAll">Download all data (Excel)</button></section>
    <section><h3>Staff</h3><p class="muted">One person per line: <b>Name | Role</b>. Roles: ${esc(L.Roles.join(', '))}.</p>
      <textarea id="staffTxt" rows="8">${esc((S.cfg.staff || []).map(s => s.name + ' | ' + s.role).join('\n'))}</textarea>
      <button data-act="saveStaff">Save staff</button></section>
    <section><h3>Session types</h3><p class="muted">One per line: <b>Session type | Department</b> (P&amp;O, Rehabilitation or MHPSS). Do not rename "Assessment" or "MHPSS session".</p>
      <textarea id="typesTxt" rows="10">${esc(L.SessionTypes.map(t => t + ' | ' + (S.cfg.deptMap[t] || '')).join('\n'))}</textarea>
      <button data-act="saveTypes">Save session types</button></section>
    <section><h3>Lists</h3><p class="muted">One value per line. One spelling each. Removing a value does not change old rows.</p>
      <div class="lists">${editable.map(k => `<label>${esc(k)}<textarea data-list="${k}" rows="5">${esc((L[k] || []).join('\n'))}</textarea></label>`).join('')}</div>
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

/* ───────────── Forms ───────────── */
// field: { n: name, l: label, t: text|date|select|chips|check|textarea|number|radio, list, req, v: value, show: vals => bool, hint, opts }
function openForm(title, sub, fields, onSubmit, okLabel) {
  const dlg = $('#dlg');
  const vals = {};
  fields.forEach(f => { if (f.n) vals[f.n] = f.v !== undefined ? f.v : (f.t === 'chips' ? [] : f.t === 'check' ? false : ''); });
  const draw = () => {
    $('#dlgBody').innerHTML = fields.map(f => {
      if (f.show && !f.show(vals)) return '';
      if (f.t === 'h') return `<h4>${esc(f.l)}</h4>${f.hint ? `<p class="muted small wide">${esc(f.hint)}</p>` : ''}`;
      if (f.t === 'html') return f.html(vals);
      const opts = typeof f.list === 'function' ? f.list(vals) : (Array.isArray(f.list) ? f.list : (lists()[f.list] || []));
      const lab = `<span>${esc(typeof f.l === 'function' ? f.l(vals) : f.l)}${f.req ? ' <i>*</i>' : ''}</span>`;
      let inp;
      if (f.t === 'select') inp = `<select name="${f.n}"><option value=""></option>${opts.map(o => `<option${o === vals[f.n] ? ' selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
      else if (f.t === 'radio') inp = `<div class="chips">${opts.map(o => `<label class="ch${o === vals[f.n] ? ' on' : ''}"><input type="radio" name="${f.n}" value="${esc(o)}"${o === vals[f.n] ? ' checked' : ''}>${esc(o)}</label>`).join('')}</div>`;
      else if (f.t === 'chips') inp = `<div class="chips">${opts.map(o => `<label class="ch${vals[f.n].includes(o) ? ' on' : ''}"><input type="checkbox" data-multi="${f.n}" value="${esc(o)}"${vals[f.n].includes(o) ? ' checked' : ''}>${esc(o)}</label>`).join('')}${opts.length ? '' : '<span class="muted">none</span>'}</div>`;
      else if (f.t === 'check') return `<label class="field check${f.wide ? ' wide' : ''}"><input type="checkbox" name="${f.n}"${vals[f.n] ? ' checked' : ''}> ${f.bold ? '<b>' + esc(f.l) + '</b>' : esc(f.l)}</label>`;
      else if (f.t === 'textarea') inp = `<textarea name="${f.n}" rows="2" dir="auto">${esc(vals[f.n])}</textarea>`;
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
      const msg = onSubmit(vals);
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

function apply(res, action, details) { DB.save(res.writes, action, details); return res.result; }
const benName = id => (S.bens.get(id) || {}).FullName || id;
const who = id => `<b dir="auto">${esc(benName(id))}</b> · ${esc(id)}`;

const BEN_EXTRA = [
  { t: 'h', l: '2 · Ask now if possible' },
  { n: 'Gender', l: 'Gender', t: 'radio', list: 'Gender' },
  { n: 'DateOfBirth', l: 'Date of birth', t: 'date' },
  { n: 'BirthYear', l: 'Birth year (only if the full date is not known)', t: 'number', show: v => !v.DateOfBirth }
];
/* Limbs: tick each limb, then its condition and level. Cause, date and hospital can be the same for all limbs. */
function limbFields(init) {
  const names = lists().Limb;
  const ticked = v => names.map((_, i) => i).filter(i => v['lb' + i]);
  const shareShown = (v, i) => v['lb' + i] && (!v.limbSame || ticked(v).length < 2 || ticked(v)[0] === i);
  const lab = (i, what) => v => (v.limbSame && ticked(v).length > 1 ? what + ' (all limbs)' : names[i] + ' · ' + what.toLowerCase());
  const has = i => init.find(l => l.Limb === names[i]);
  const first = init[0] || {};
  const same = init.length < 2 || init.every(l => l.Cause === first.Cause && l.AmputationDate === first.AmputationDate && l.HospitalName === first.HospitalName);
  const f = [{ t: 'h', l: '3 · Limbs', hint: 'Tick every limb affected. A person with both legs has two limbs, each with its own level.' }];
  names.forEach((nm, i) => f.push({ n: 'lb' + i, l: nm, t: 'check', bold: true, v: !!has(i) }));
  f.push({ n: 'limbSame', l: 'Same cause, date and hospital for all limbs', t: 'check', wide: true, v: same, show: v => ticked(v).length > 1 });
  names.forEach((nm, i) => {
    const o = has(i) || {};
    const show = v => !!v['lb' + i];
    f.push({ t: 'h', l: nm, show },
      { n: 'lc' + i, l: 'Condition', t: 'radio', list: 'Condition', v: o.Condition || 'Amputation', show },
      { n: 'll' + i, l: 'Level', t: 'select', list: () => P.levelList(S, nm), v: o.Level || '', show },
      { n: 'lx' + i, l: lab(i, 'Cause'), v: o.Cause || '', show: v => shareShown(v, i) },
      { n: 'ld' + i, l: lab(i, 'Date of amputation'), t: 'date', v: o.AmputationDate || '', show: v => shareShown(v, i) },
      { n: 'lh' + i, l: lab(i, 'Hospital name'), v: o.HospitalName || '', show: v => shareShown(v, i) });
  });
  return f;
}
function limbsFromVals(v) {
  const names = lists().Limb;
  const t = names.map((_, i) => i).filter(i => v['lb' + i]);
  const src = i => (v.limbSame && t.length > 1 ? t[0] : i);
  return t.map(i => ({ Limb: names[i], Condition: v['lc' + i] || 'Amputation', Level: v['ll' + i] || '',
    Cause: v['lx' + src(i)] || '', AmputationDate: v['ld' + src(i)] || '', HospitalName: v['lh' + src(i)] || '' }));
}
const BEN_LATER = [
  { t: 'h', l: '4 · More (can be filled later)' },
  { n: 'Phone2', l: 'Second phone', t: 'tel' },
  { n: 'ReferralSource', l: 'Referral source', t: 'select', list: v => uniqL(lists().ReferralSource.concat(lists().RefOrganization)) },
  { n: 'GeneralAssessmentInSurveyCTO', l: 'General assessment in SurveyCTO', t: 'radio', list: 'YesNo' },
  { n: 'AssignedPhysio', l: 'Assigned physio (optional)', t: 'select', list: () => (S.cfg.staff || []).filter(s => s.role === 'Physio').map(s => s.name) },
  { n: 'Notes', l: 'Notes', t: 'textarea', wide: true }
];
/** Which limb(s) the device is for. Several limbs = one row each. */
const limbPick = (bv, show) => ({ n: 'Limbs', l: 'For which limb', t: 'chips', wide: true, list: bv.limbs.map(l => l.Limb + ''), v: bv.limbs.length === 1 ? [bv.limbs[0].Limb] : [],
  show: v => show(v) && bv.limbs.length > 0, hint: bv.limbs.length > 1 ? 'Tick both for a pair: each limb is saved as its own row (counted as two prostheses).' : '' });
const uniqL = a => a.filter((x, i) => a.indexOf(x) === i);
const AFTER_REG = ['Start the visit now', 'Add to Waiting now', 'Just save'];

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
    const hits = q.length >= 2 ? P.search(S, q).slice(0, 12) : [];
    const stOf = id => { try { return P.statusOne(S, id).CurrentStatus; } catch (e) { return ''; } };
    $('#vres').innerHTML = (q.length < 2 ? '<p class="muted">Type at least 2 letters or digits.</p>'
      : hits.length ? hits.map(b => `<div class="vrow"><div class="grow"><b dir="auto">${esc(b.FullName)}</b><br><span class="muted small">ID ${esc(b.NationalID)} · ${esc(b.Phone)} · ${esc(b.Branch)}</span></div>
        ${chip(stOf(b.NationalID))}<button class="primary" data-act="walkin" data-id="${esc(b.NationalID)}">Record now</button><button data-act="addWaiting" data-id="${esc(b.NationalID)}">Add to waiting</button></div>`).join('')
      : '<p class="muted">Nobody found with this name, ID or phone.</p>')
      + `<div class="notfound"><span><b>Not in the list?</b> Register them first. The visit continues right after.</span><button data-act="registerFromVisit">Register new person</button></div>`;
  };
  body.oninput = e => { if (e.target.id === 'vq') draw(); };
  draw();
  if (!dlg.open) dlg.showModal();
  $('#vq').focus();
}

const ACT = {
  nav: d => { $('#gq').value = ''; st.q = ''; go(d.view); },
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
  statusFilter: d => { st.statusFilter = d.v; st.flaggedOnly = false; render(); },
  flagged: () => { st.flaggedOnly = !st.flaggedOnly; st.statusFilter = ''; render(); },

  register: d => openForm('New person', 'Only part 1 is needed now. The rest can be filled later from the person page; Follow-up lists what is missing.', [
    { t: 'h', l: '1 · Basic details (needed now)' },
    { n: 'NationalID', l: 'National ID (9 digits)', show: v => !v.noId, hint: v => v.NationalID && v.NationalID.length === 9 ? (P.validId(v.NationalID) ? '✓ ID is correct' : '✗ This ID is not correct. Check the digits.') : '' },
    { n: 'noId', l: 'No ID yet (use a temporary ID)', t: 'check' },
    { n: 'FullName', l: 'Full name', req: true, wide: true },
    { n: 'Phone', l: 'Phone', t: 'tel', req: true },
    { n: 'Address', l: 'Address', req: true },
    { n: 'Branch', l: 'Branch', t: 'radio', list: 'Branch', req: true, v: st.branch || lists().Branch[0] },
    { n: 'then', l: 'After saving', t: 'radio', wide: true, list: AFTER_REG, v: d && d.fromVisit ? AFTER_REG[0] : AFTER_REG[1] },
    ...BEN_EXTRA, ...limbFields([]), ...BEN_LATER
  ], v => {
    v.Limbs = limbsFromVals(v);
    v.arrivedNow = v.then !== AFTER_REG[2];
    const r = apply(P.register(S, v), 'Register', v.NationalID || 'temporary ID');
    if (v.then === AFTER_REG[0] && r.visitId) setTimeout(() => ACT.tick({ id: r.visitId }), 0);
    else if (r.visitId) go('today'); else go('ben', { benId: r.NationalID, hist: 'All' });
    return 'Registered ' + r.NationalID + (r.temp ? ' (temporary ID)' : '') + (r.visitId && v.then === AFTER_REG[1] ? ' · added to Waiting now' : '');
  }, 'Save'),

  editBen: d => {
    const b = S.bens.get(d.id);
    openForm('Edit details', who(d.id), [
      { n: 'FullName', l: 'Full name', req: true, wide: true, v: b.FullName || '' },
      { n: 'Phone', l: 'Phone', t: 'tel', req: true, v: b.Phone || '' },
      { n: 'Address', l: 'Address', v: b.Address || '' },
      { n: 'Branch', l: 'Branch', t: 'radio', list: 'Branch', v: b.Branch || '' },
      ...BEN_EXTRA.map(f => Object.assign({}, f, { v: b[f.n] || '' })), ...limbFields(P.limbsOf(b)), ...BEN_LATER.map(f => Object.assign({}, f, { v: b[f.n] || '' }))
    ].map(f => f.t === 'h' ? Object.assign({}, f, { v: undefined }) : f), v => {
      delete v.undefined;
      v.Limbs = limbsFromVals(v);
      const r = apply(P.updateBen(S, d.id, v), 'Edit person', d.id);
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
    const done = P.asList(visit.SessionTypes);
    const isA = v => v.SessionTypes.includes('Assessment') && !hasA;
    openForm('Record what happened', who(visit.NationalID) + ` · arrived ${esc(P.hhmm(visit.CreatedAt))}` + (visit.LinkedApptID && S.appts.get(visit.LinkedApptID) ? ' · appointment: ' + esc(S.appts.get(visit.LinkedApptID).Purpose) : ' · walk-in') + (done.length || prevWork.length ? `<br><span class="muted">Already saved: ${esc(done.concat(prevWork).join(', '))}. Tick only what is new.</span>` : ''), [
      { t: 'h', l: '1 · Who worked with them' },
      { n: 'roles', l: 'Roles', t: 'chips', list: 'Roles', v: P.asList(visit.StaffInvolved), wide: true },
      { n: 'StaffNames', l: 'Who', t: 'chips', wide: true, list: v => v.roles.flatMap(staffOf), show: v => v.roles.length > 0, v: P.asList(visit.StaffNames) },
      { t: 'h', l: '2 · What was done', hint: 'Tick all that apply.' },
      { n: 'SessionTypes', l: 'Sessions', t: 'chips', list: () => lists().SessionTypes.filter(x => !done.includes(x)), wide: true },
      { n: 'workType', l: 'Device work', t: 'radio', list: () => ['None'].concat(lists().WorkType), v: 'None', wide: true },
      { t: 'h', l: '3 · Details', hint: 'Only for what you ticked above.', show: v => v.workType !== 'None' || v.SessionTypes.includes('MHPSS session') || isA(v) },
      { n: 'MHPSSFormat', l: 'MHPSS format', t: 'radio', list: 'MHPSSFormat', v: 'Individual', show: v => v.SessionTypes.includes('MHPSS session') },
      limbPick(bv, v => v.workType !== 'None'),
      { n: 'Phase', l: 'Prosthesis type', t: 'radio', list: 'Phase', v: visit.Phase || bv.ben.lastPhase || '', show: v => v.workType !== 'None', hint: v => v.workType === 'New prosthesis' ? 'Required for a new prosthesis' : 'Temporary or Definitive, if it applies' },
      { n: 'Components', l: 'Components used', t: 'chips', list: 'Components', wide: true, show: v => v.workType !== 'None' && v.workType !== 'Maintenance', req: false },
      { n: 'DeviceSource', l: 'Device source', t: 'radio', list: 'DeviceSource', v: 'HI', show: v => v.workType !== 'None' },
      { n: 'Item', l: 'Item / details', show: v => v.workType !== 'None' },
      { n: 'CertificateArchived', l: 'Certificate archived', t: 'check', show: v => v.workType !== 'None' },
      { n: 'AssessedBy', l: 'Assessed by', t: 'radio', list: v => v.StaffNames.length ? v.StaffNames : (S.cfg.staff || []).map(s => s.name), show: isA },
      { n: 'AssessOutcome', l: 'Assessment outcome', t: 'select', list: 'AssessOutcome', show: isA },
      { n: 'Action', l: 'Action (decision)', t: 'select', list: 'AssessAction', req: true, show: isA },
      { n: 'SurgerySinceLast', l: 'Surgery since last assessment?', t: 'radio', list: 'YesNo', show: v => isA(v) && bv.assessments.some(P.isLive) },
      { n: 'SurgeryType', l: 'Surgery type', t: 'select', list: 'SurgeryType', show: v => v.SurgerySinceLast === 'Yes' },
      { n: 'SurgeryDate', l: 'Surgery date', t: 'date', show: v => v.SurgerySinceLast === 'Yes' },
      { n: 'SurgeryLimbs', l: 'Which limb had the surgery?', t: 'chips', list: bv.limbs.map(l => l.Limb), wide: true, show: v => v.SurgerySinceLast === 'Yes' && bv.limbs.length > 1 },
      ...bv.limbs.map((l, i) => ({ n: 'al' + i, l: l.Limb + ' · level now', t: 'select', list: () => P.levelList(S, l.Limb), v: l.LevelNow || '', show: isA })),
      { t: 'html', html: () => `<p class="note warn wide">No limbs recorded for this person yet. Add them in Edit details so each limb's level is kept.</p>`, show: v => isA(v) && !bv.limbs.length },
      { t: 'h', l: '4 · Donor and notes' },
      { n: 'Donor', l: 'Donor', t: 'select', list: 'Donor', v: visit.Donor || S.cfg.settings.DefaultDonor },
      { n: 'Notes', l: 'Notes', t: 'textarea', wide: true }
    ], v => {
      const names = v.StaffNames.filter(n => v.roles.includes(role[n]));
      const work = v.workType !== 'None' ? { WorkType: v.workType, Limbs: v.Limbs, Components: v.workType === 'Maintenance' ? [] : v.Components, DeviceSource: v.DeviceSource, Item: v.Item, CertificateArchived: v.CertificateArchived, Phase: v.Phase } : null;
      const r = apply(P.completeVisit(S, d.id, {
        SessionTypes: v.SessionTypes, MHPSSFormat: v.MHPSSFormat, StaffInvolved: v.roles, StaffNames: names, Phase: v.Phase, Donor: v.Donor, Notes: v.Notes, work,
        assessment: { AssessedBy: v.AssessedBy, AssessOutcome: v.AssessOutcome, Action: v.Action, SurgerySinceLast: v.SurgerySinceLast, SurgeryType: v.SurgeryType, SurgeryDate: v.SurgeryDate, SurgeryLimbs: v.SurgeryLimbs,
          LimbLevels: bv.limbs.map((l, i) => ({ Limb: l.Limb, Level: v['al' + i] || '' })) }
      }), 'Visit', d.id);
      if (st.view !== 'today' && st.view !== 'ben') go('today');
      return 'Saved' + (r.department ? ' · ' + r.department : '') + (r.assessId ? ' · assessment added' : '') + (r.workIds.length ? ' · device work added' + (r.workIds.length > 1 ? ' (' + r.workIds.length + ' rows, one per limb)' : '') : '');
    }, 'Save visit');
  },

  appt: d => {
    const bv = P.benView(S, d.id);
    openForm('New appointment', who(d.id), [
      { n: 'ApptDate', l: 'Date', t: 'date', req: true, v: P.addDays(P.today(), 7) },
      { n: 'ApptSlot', l: 'Time', t: 'radio', list: 'ApptSlot' },
      { n: 'Purpose', l: 'Purpose', t: 'radio', list: 'ApptPurpose', req: true, wide: true },
      { n: 'Phase', l: 'Prosthesis type', t: 'radio', list: 'Phase', v: bv.ben.lastPhase },
      { n: 'Notes', l: 'Notes', t: 'textarea', wide: true }
    ], v => { apply(P.addAppointment(S, Object.assign({ NationalID: d.id }, v)), 'Appointment', d.id); return 'Appointment saved for ' + v.ApptDate; });
  },

  work: d => {
    const bv = P.benView(S, d.id);
    openForm('Device work', who(d.id) + '<br><span class="muted">For work done during a visit, use Start visit / Record instead. This is for workshop jobs without a visit.</span>', [
      { n: 'WorkDate', l: 'Date', t: 'date', req: true, v: P.today() },
      { n: 'WorkType', l: 'Work type', t: 'radio', list: 'WorkType', req: true, wide: true },
      limbPick(bv, () => true),
      { n: 'Phase', l: 'Prosthesis type', t: 'radio', list: 'Phase', v: bv.ben.lastPhase },
      { n: 'Components', l: 'Components used', t: 'chips', list: 'Components', wide: true, show: v => v.WorkType !== 'Maintenance' },
      { n: 'DeviceSource', l: 'Device source', t: 'radio', list: 'DeviceSource', v: 'HI' },
      { n: 'Quantity', l: 'Quantity', t: 'number', v: '1' },
      { n: 'Item', l: 'Item / details' },
      { n: 'Donor', l: 'Donor', t: 'select', list: 'Donor', v: S.cfg.settings.DefaultDonor },
      { n: 'CertificateArchived', l: 'Certificate archived', t: 'check' },
      { n: 'Notes', l: 'Notes', t: 'textarea', wide: true }
    ], v => { if (v.WorkType === 'Maintenance') v.Components = []; const r = P.addDeviceWork(S, Object.assign({ NationalID: d.id }, v)); apply(r, 'Device work', d.id); return 'Device work saved' + (r.ids.length > 1 ? ' (' + r.ids.length + ' rows, one per limb)' : ''); });
  },

  ref: d => openForm('New referral', who(d.id) + '<br><span class="muted">Saved as Pending. Set the outcome later in Referrals.</span>', [
    { n: 'RefDate', l: 'Date', t: 'date', req: true, v: P.today() },
    { n: 'Direction', l: 'Direction', t: 'radio', list: 'RefDirection', req: true },
    { n: 'Organization', l: 'Organization (from / to)', t: 'select', list: 'RefOrganization', req: true },
    { n: 'FocalPoint', l: 'Focal point' },
    { n: 'Reason', l: 'Reason', t: 'textarea', wide: true },
    { n: 'Notes', l: 'Notes', t: 'textarea', wide: true }
  ], v => { apply(P.addReferral(S, Object.assign({ NationalID: d.id }, v)), 'Referral', d.id); return 'Referral saved (Pending)'; }),

  refOutcome: d => {
    const r = S.refs.get(d.id);
    openForm('Referral outcome', who(r.NationalID) + ` · ${esc(r.Direction)} · ${esc(r.Organization)} · ${esc(r.RefDate)}`, [
      { n: 'Outcome', l: 'Outcome', t: 'radio', list: () => lists().RefOutcome.filter(x => x !== 'Pending'), req: true },
      { n: 'OutcomeDate', l: 'Outcome date', t: 'date', v: P.today() },
      { n: 'InSurveyCTO', l: 'Entered in SurveyCTO?', t: 'radio', list: 'YesNo', show: v => v.Outcome === 'Successful' },
      { n: 'Notes', l: 'Notes', t: 'textarea', wide: true }
    ], v => { apply(P.setReferralOutcome(S, d.id, v), 'Referral outcome', d.id); return 'Outcome saved'; });
  },

  close: d => openForm('Close case', who(d.id) + '<br><span class="muted">The person can come back later. New visits continue the history.</span>', [
    { n: 'ClosureDate', l: 'Date', t: 'date', req: true, v: P.today() },
    { n: 'Reason', l: 'Reason', t: 'radio', list: 'ClosureReason', req: true, wide: true },
    { n: 'Notes', l: 'Notes', t: 'textarea', wide: true }
  ], v => { apply(P.addClosure(S, Object.assign({ NationalID: d.id }, v)), 'Closure', d.id); return 'Case closed'; }, 'Close case'),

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

  void: d => openForm('Void ' + (P.EVENTS[d.k] || {}).label, `${esc(d.id)}<br><span class="muted">Nothing is deleted. The row stays, marked Voided, and is left out of reports.${d.k === 'visits' ? ' Its assessment and device work are voided too.' : ''}</span>`,
    [{ n: 'reason', l: 'Reason', req: true, wide: true }],
    v => { apply(P.voidRow(S, d.k, d.id, v.reason), 'Void', d.k + ' ' + d.id + ': ' + v.reason); return 'Voided'; }, 'Void'),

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
    const staff = $('#staffTxt').value.split('\n').map(l => l.split('|').map(x => x.trim())).filter(p => p[0]).map(p => ({ name: p[0], role: p[1] || '' }));
    const bad = staff.filter(s => !lists().Roles.includes(s.role));
    if (bad.length) throw new P.UserError('Unknown role for: ' + bad.map(s => s.name).join(', ') + '. Use one of: ' + lists().Roles.join(', '));
    DB.saveConfig({ staff }); toast('Staff saved');
  },
  saveTypes: () => {
    const pairs = $('#typesTxt').value.split('\n').map(l => l.split('|').map(x => x.trim())).filter(p => p[0]);
    const bad = pairs.filter(p => !['P&O', 'Rehabilitation', 'MHPSS'].includes(p[1]));
    if (bad.length) throw new P.UserError('Department must be P&O, Rehabilitation or MHPSS for: ' + bad.map(p => p[0]).join(', '));
    const L = Object.assign({}, lists(), { SessionTypes: pairs.map(p => p[0]) });
    DB.saveConfig({ lists: L, deptMap: Object.fromEntries(pairs) }); toast('Session types saved');
  },
  saveLists: () => {
    const L = Object.assign({}, lists());
    document.querySelectorAll('[data-list]').forEach(t => { L[t.dataset.list] = uniqL(t.value.split('\n').map(x => x.trim()).filter(Boolean)); });
    if (!L.Branch.length) throw new P.UserError('Keep at least one branch.');
    DB.saveConfig({ lists: L }); fillBranch(); toast('Lists saved');
  },
  saveSettings: () => {
    DB.saveConfig({ settings: { FlagDays: Number($('#setFlag').value) || 30, ChildAgeUnder: Number($('#setChild').value) || 18, DefaultDonor: $('#setDonor').value, DefaultCenter: $('#setCenter').value } });
    toast('Saved');
  },
  saveEmails: () => {
    const e = uniqL($('#emailsTxt').value.split(/[\s,;]+/).map(x => x.trim().toLowerCase()).filter(x => x.includes('@')));
    if (!e.length) throw new P.UserError('Write at least one email.');
    toast('Saving users…');
    DB.saveAccess(e).then(() => toast('Users saved: ' + e.length + ' email(s). They can sign in now.'))
      .catch(err => toast(err.code === 'permission-denied' ? 'Not saved: only the admin (the email in the Firebase rules) can change users.' : 'Not saved: ' + (err.code || err.message), true));
  }
};
document.addEventListener('input', e => {
  if (e.target.id === 'q') { st.q = e.target.value; render(); }
  if (e.target.id === 'gq') { st.q = e.target.value; st.statusFilter = ''; st.flaggedOnly = false; if (st.view !== 'people') go('people'); else render(); }
});
document.addEventListener('submit', e => e.preventDefault());
// fill the users box when Settings opens
new MutationObserver(() => {
  const t = $('#emailsTxt');
  if (t && !t.dataset.loaded) { t.dataset.loaded = '1'; const un = DB.watchAccess(list => { t.placeholder = list === null ? 'Only the admin can see this list.' : 'one email per line'; if (list) t.value = list.join('\n'); un && un(); }); }
}).observe($('#main'), { childList: true });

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
  navigator.serviceWorker.register('sw.js').then(reg => {
    reg.addEventListener('updatefound', () => {
      const w = reg.installing;
      w && w.addEventListener('statechange', () => {
        if (w.state === 'installed' && navigator.serviceWorker.controller) $('#update').hidden = false;
      });
    });
  }).catch(() => {});
}
ACT.reload = () => location.reload();

boot();
