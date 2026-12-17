import * as P from './logic.js';
import * as DB from './db.js';

const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const S = DB.store;
const lists = () => S.cfg.lists;
const st = { view: 'today', benId: null, q: '', branch: localStorage.getItem('po.branch') || '', sessionMode: false,
  statusFilter: '', flaggedOnly: false, rep: null, repF: null };

/* ───────────── Start ───────────── */
function boot() {
  $('#ver').textContent = 'v' + P.APP_VERSION;
  if (!DB.init()) return screen('setup');
  screen('loading');
  DB.watchUser(u => {
    if (!u) { DB.stop(); return screen('login'); }
    $('#who').textContent = u.email;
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
  if (name === 'denied') {
    $('#deniedEmail').textContent = (DB.user() || {}).email || '';
    // try again by itself: the admin may add this email in a moment
    clearTimeout(screen.retry); screen.retry = setTimeout(() => location.reload(), 20000);
  }
  if (name === 'app') { fillBranch(); render(); }
}
document.addEventListener('click', e => {
  const a = e.target.closest('[data-act]');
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
  sel.innerHTML = '<option value="">All branches</option>' + lists().Branch.map(b => `<option${b === st.branch ? ' selected' : ''}>${esc(b)}</option>`).join('');
}
$('#branch').addEventListener('change', e => { st.branch = e.target.value; localStorage.setItem('po.branch', st.branch); render(); });

/* ───────────── Views ───────────── */
function go(view, extra) { if (view === 'ben' && st.view !== 'ben') st.prev = st.view; Object.assign(st, { view }, extra || {}); render(); window.scrollTo(0, 0); }
function render() {
  if (!DB.sync.loaded) return;
  document.querySelectorAll('#nav [data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === st.view || (st.view === 'ben' && b.dataset.view === 'find')));
  // No-show: days passed without arrival (once per day per device)
  const t = P.today();
  if (localStorage.getItem('po.noshow') !== t) { localStorage.setItem('po.noshow', t); const w = P.noShowWrites(S); if (w.length) DB.save(w, 'No-show', w.length + ' appointment(s)'); }
  const v = VIEWS[st.view] || VIEWS.today;
  $('#main').innerHTML = v();
  if (st.view === 'find') { const q = $('#q'); q.focus(); q.setSelectionRange(q.value.length, q.value.length); }
  if (st.view === 'reports' && st.rep) { /* kept */ }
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
    return `<div class="row between"><h2>Today · ${esc(d.today)}</h2>
      <div class="row"><button data-act="sessionNoAppt" class="primary">Record session (no appointment)</button>
      <button data-act="register">Register new person</button></div></div>
    <section><h3>Expected appointments <span class="n">${d.expected.length}</span></h3>
    ${table(['Time', 'Name', 'Phone', 'Purpose', ''], d.expected.map(r => `<tr><td>${esc(r.ApptSlot)}</td><td>${nameLink(r.NationalID, r.FullName)}</td><td>${esc(r.Phone)}</td><td>${esc(r.Purpose)}</td>
      <td class="acts"><button class="primary" data-act="arrived" data-id="${r.ApptID}">Arrived</button> <button data-act="cancelAppt" data-id="${r.ApptID}">Cancel</button></td></tr>`), 'No more appointments today.')}</section>
    <section><h3>Waiting queue <span class="n">${d.queue.length}</span></h3>
    ${table(['Arrived', 'Name', 'Type', ''], d.queue.map(r => `<tr><td>${esc(r.Arrived)}</td><td>${nameLink(r.NationalID, r.FullName)}</td><td>${chip(r.Booked, r.Booked === 'Booked' ? 'blue' : '')}</td>
      <td class="acts"><button class="primary" data-act="tick" data-id="${r.VisitID}">Tick what happened</button> <button class="link" data-act="void" data-k="visits" data-id="${r.VisitID}">void</button></td></tr>`), 'Nobody waiting.')}</section>
    <section><h3>Done today <span class="n">${d.done.length}</span></h3>
    ${table(['Arrived', 'Name', 'What happened', 'Dept', ''], d.done.map(r => `<tr><td>${esc(r.Arrived)}</td><td>${nameLink(r.NationalID, r.FullName)}</td><td>${esc(r.Did)}</td><td>${esc(r.Department)}</td>
      <td class="acts"><button data-act="tick" data-id="${r.VisitID}">Add more</button></td></tr>`), 'Nothing done yet.')}</section>
    <section><h3>Incomplete records <span class="n">${d.incomplete.length}</span></h3>
    ${table(['Registered', 'Name', 'Missing'], d.incomplete.map(r => `<tr><td>${esc(r.RegDate)}</td><td>${nameLink(r.NationalID, r.FullName)} ${r.temp ? chip('temporary ID', 'warn') : ''}</td><td class="muted">${esc(miss(r.missing))}</td></tr>`), 'All records complete.')}</section>`;
  },

  find() {
    const hits = P.search(S, st.q);
    const stOf = id => { try { return P.statusOne(S, id).CurrentStatus; } catch (e) { return ''; } };
    return `<h2>${st.sessionMode ? 'Record session: find the person' : 'Find a person'}</h2>
    <div class="row"><input id="q" class="big" placeholder="National ID, name or phone" value="${esc(st.q)}" autocomplete="off" dir="auto">
    <button data-act="register">Register new person</button></div>
    ${st.q.trim().length < 2 ? `<p class="muted">Type at least 2 letters or digits. ${S.bens.size} people registered.</p>` :
      table(['Name', 'National ID', 'Phone', 'Branch', 'Status', ''], hits.map(b => `<tr><td>${nameLink(b.NationalID, b.FullName)}</td><td>${esc(b.NationalID)}</td><td>${esc(b.Phone)}</td><td>${esc(b.Branch)}</td>
        <td>${chip(stOf(b.NationalID))} ${b.RecordStatus !== 'Complete' ? chip('incomplete', 'warn') : ''}</td>
        <td class="acts"><button class="primary" data-act="walkin" data-id="${esc(b.NationalID)}">Arrived now → tick what happened</button></td></tr>`),
      'Nobody found. Check the spelling, or register a new person.')}`;
  },

  ben() {
    let d;
    try { d = P.benView(S, st.benId); } catch (e) { return `<p>Person not found.</p>`; }
    const b = d.ben, s = d.status, id = b.NationalID;
    const vbtn = (k, r) => P.isLive(r) ? `<button class="link" data-act="void" data-k="${k}" data-id="${r[P.EVENTS[k].id]}">void</button>` : chip('voided', 'bad');
    const tr = (r, cells, k) => `<tr class="${P.isLive(r) && r.Status !== 'Cancelled' ? '' : 'voided'}">${cells.map(c => `<td>${c}</td>`).join('')}<td class="acts">${vbtn(k, r)}</td></tr>`;
    const info = [['Phone', [b.Phone, b.Phone2].filter(Boolean).join(' / ')], ['Address', b.Address], ['Branch', b.Branch], ['Registered', b.RegDate],
      ['Gender', b.Gender], ['Date of birth', b.DateOfBirth || (b.BirthYear ? b.BirthYear + ' (year only)' : '')], ['Age now', b.AgeNow === '' ? '' : b.AgeNow + ' (' + b.AgeGroupNow + ')'],
      ['Referral source', b.ReferralSource], ['General assessment in SurveyCTO', b.GeneralAssessmentInSurveyCTO], ['Assigned physio', b.AssignedPhysio], ['Notes', b.Notes]];
    return `<div class="row between"><div><h2><span dir="auto">${esc(b.FullName)}</span></h2>
      <div class="muted">ID ${esc(id)} ${P.isTempId(id) ? chip('temporary ID', 'warn') : ''} · ${chip(s.CurrentStatus)} ${s.Active === 'Yes' ? chip('active', 'green') : chip('not active')} ${s.Flag ? chip(s.Flag, 'warn') : ''}
      · last visit ${esc(s.LastVisitDate || '—')}</div></div>
      <button data-act="back">← Back</button></div>
    ${b.missing.length ? `<div class="note warn">Missing: ${esc(miss(b.missing))}. <a href="#" data-act="editBen" data-id="${esc(id)}">Complete now</a></div>` : ''}
    <div class="row wrap">
      <button class="primary" data-act="walkin" data-id="${esc(id)}">Arrived now → tick what happened</button>
      <button data-act="appt" data-id="${esc(id)}">Appointment</button>
      <button data-act="work" data-id="${esc(id)}">Device work</button>
      <button data-act="ref" data-id="${esc(id)}">Referral</button>
      <button data-act="doc" data-id="${esc(id)}">Document</button>
      <button data-act="close" data-id="${esc(id)}">Close case</button>
      <button data-act="editBen" data-id="${esc(id)}">Edit details</button>
      <button data-act="fixId" data-id="${esc(id)}">Correct National ID</button>
    </div>
    <section class="grid2">${info.map(([k, v]) => `<div><span class="muted">${esc(k)}</span><br><b dir="auto">${esc(v || '—')}</b></div>`).join('')}</section>
    <section><h3>Limbs <span class="muted small">${esc(P.limbGroup(d.limbs))}</span></h3>${table(['Limb', 'Condition', 'Level at registration', 'Level now', 'Cause', 'Date of amputation', 'Hospital'],
      d.limbs.map(l => `<tr><td><b>${esc(l.Limb)}</b></td><td>${esc(l.Condition)}</td><td>${esc(l.Level || '—')}</td><td>${l.LevelChangedOn ? `<b>${esc(l.LevelNow)}</b> <span class="muted small">since ${esc(l.LevelChangedOn)}</span>` : esc(l.LevelNow || '—')}</td><td dir="auto">${esc(l.Cause)}</td><td>${esc(l.AmputationDate)}</td><td dir="auto">${esc(l.HospitalName)}</td></tr>`),
      'No limbs recorded yet. Use Edit details to add them.')}</section>
    <section><h3>Visits</h3>${table(['Date', 'Arrived', 'What happened', 'Staff', 'Type', 'Donor', 'Booked', ''],
      d.visits.map(r => tr(r, [esc(r.VisitDate), esc(P.hhmm(r.CreatedAt)), esc(r.SessionTypes || '(nothing ticked)') + (r.MHPSSFormat ? ' · MHPSS ' + esc(r.MHPSSFormat) : ''), esc(r.StaffNames), esc(r.Phase), esc(r.Donor), r.LinkedApptID ? 'Booked' : 'Walk-in'], 'visits')))}</section>
    <section><h3>Assessments</h3>${table(['#', 'Date', 'By', 'Outcome', 'Action', 'Surgery since last', 'Levels at this assessment', ''],
      d.assessments.map(r => tr(r, [r.AssessNo ? '#' + r.AssessNo : '', esc(r.AssessDate), esc(r.AssessedBy), esc(r.AssessOutcome), esc(r.Action), esc([r.SurgerySinceLast, r.SurgeryType, r.SurgeryLimbs, r.SurgeryDate].filter(Boolean).join(' · ')), esc(r.CurrentAmputationLevel)], 'assess')))}</section>
    <section><h3>Device work</h3>${table(['Date', 'Work', 'Limb', 'Type', 'Source', 'Components', 'Donor', 'Certificate', ''],
      d.deviceWork.map(r => tr(r, [esc(r.WorkDate), esc(r.WorkType), esc([r.Limb, r.LimbLevel].filter(Boolean).join(' · ')), esc(r.Phase), esc(r.DeviceSource), esc(r.Components), esc(r.Donor), r.CertificateArchived ? '✓' : ''], 'work')))}</section>
    <section><h3>Appointments</h3>${table(['Date', 'Time', 'Purpose', 'Status', ''],
      d.appointments.map(r => `<tr><td>${esc(r.ApptDate)}</td><td>${esc(r.ApptSlot)}</td><td>${esc(r.Purpose)}</td><td>${esc(r.Status)}</td><td class="acts">${r.Status === 'Scheduled' ? `<button data-act="cancelAppt" data-id="${r.ApptID}">Cancel</button>` : ''}</td></tr>`))}</section>
    <section><h3>Referrals</h3>${table(['Date', 'Direction', 'Organization', 'Focal point', 'Outcome', ''],
      d.referrals.map(r => tr(r, [esc(r.RefDate), esc(r.Direction), esc(r.Organization), esc(r.FocalPoint), esc(r.Outcome) + (r.Outcome === 'Pending' && P.isLive(r) ? ` <button data-act="refOutcome" data-id="${r.RefID}">Set outcome</button>` : '')], 'refs')))}</section>
    <section><h3>Documents</h3>${table(['Date', 'Type', 'Name', ''],
      d.documents.map(r => tr(r, [esc(r.DocDate), esc(r.DocType), `<a href="${esc(r.FileURL)}" target="_blank" rel="noopener">${esc(r.FileName || 'Open')}</a>`], 'docs')))}</section>
    <section><h3>Closures</h3>${table(['Date', 'Reason', 'Notes', ''], d.closures.map(r => tr(r, [esc(r.ClosureDate), esc(r.Reason), esc(r.Notes)], 'closures')))}</section>`;
  },

  referrals() {
    const p = P.pendingReferrals(S).filter(r => !st.branch || (S.bens.get(r.NationalID) || {}).Branch === st.branch);
    return `<h2>Pending referrals <span class="n">${p.length}</span></h2><p class="muted">Oldest first. Review with the referral officer.</p>
    ${table(['Days waiting', 'Name', 'Phone', 'Date', 'Direction', 'Organization', 'Focal point', ''], p.map(r => `<tr><td><b>${r.DaysWaiting}</b></td><td>${nameLink(r.NationalID, r.FullName)}</td><td>${esc(r.Phone)}</td><td>${esc(r.RefDate)}</td><td>${esc(r.Direction)}</td><td>${esc(r.Organization)}</td><td>${esc(r.FocalPoint)}</td>
      <td class="acts"><button class="primary" data-act="refOutcome" data-id="${r.RefID}">Set outcome</button></td></tr>`), 'No pending referrals.')}`;
  },

  status() {
    const s = P.statusSummary(S);
    const list = s.rows.filter(r => (!st.branch || r.Branch === st.branch) && (!st.statusFilter || r.CurrentStatus === st.statusFilter) && (!st.flaggedOnly || r.Flag))
      .sort((a, b) => (Number(b.DaysSinceLastVisit) || 0) - (Number(a.DaysSinceLastVisit) || 0));
    return `<h2>Status of all people</h2>
    <div class="cards">${Object.entries(s.counts).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<a href="#" class="card${st.statusFilter === k ? ' on' : ''}" data-act="statusFilter" data-v="${esc(k)}"><b>${n}</b><span>${esc(k)}</span></a>`).join('')}
      <a href="#" class="card${st.flaggedOnly ? ' on' : ''}" data-act="flagged"><b>${s.flagged}</b><span>No visit for more than ${esc(S.cfg.settings.FlagDays)} days</span></a>
      <div class="card"><b>${s.active}</b><span>Active of ${s.total}</span></div></div>
    ${st.statusFilter || st.flaggedOnly ? `<p><a href="#" data-act="statusFilter" data-v="">Show all</a></p>` : ''}
    ${table(['Name', 'Branch', 'Limbs', 'Status', 'Last visit', 'Days since', 'Latest action', 'Assessments'], list.slice(0, 500).map(r => `<tr><td>${nameLink(r.NationalID, r.FullName)}</td><td>${esc(r.Branch)}</td><td class="small">${esc(r.Limbs)}</td><td>${esc(r.CurrentStatus)}</td><td>${esc(r.LastVisitDate)}</td><td>${esc(r.DaysSinceLastVisit)} ${r.Flag ? chip('flag', 'warn') : ''}</td><td>${esc(r.LatestAction)}</td><td>${r.AssessmentCount}</td></tr>`))}`;
  },

  reports() {
    const f = st.repF || { from: P.today().slice(0, 8) + '01', to: P.today(), branch: st.branch };
    const opt = (name, list, label) => `<label>${label}<select name="${name}"><option value="">All</option>${list.map(x => `<option${f[name] === x ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></label>`;
    return `<h2>Reports</h2>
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
  dlg.showModal();
  const first = body.querySelector('input:not([type=checkbox]):not([type=radio]),select,textarea');
  if (first && !('ontouchstart' in window)) first.focus();
}
$('#dlgCancel').onclick = e => { e.preventDefault(); $('#dlg').close(); };

function apply(res, action, details) { DB.save(res.writes, action, details); return res.result; }
const benName = id => (S.bens.get(id) || {}).FullName || id;
const who = id => `<b dir="auto">${esc(benName(id))}</b> · ${esc(id)}`;

const BEN_EXTRA = [
  { t: 'h', l: 'Ask now if possible' },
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
  const f = [{ t: 'h', l: 'Limbs', hint: 'Tick every limb affected. A person with both legs has two limbs, each with its own level.' }];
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
  { t: 'h', l: 'Complete later' },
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

const ACT = {
  nav: d => go(d.view, { sessionMode: false }),
  open: d => go('ben', { benId: d.id }),
  back: () => go(st.prev || 'find'),
  logout: () => DB.logout(),
  login: () => DB.login().catch(e => toast('Sign-in failed: ' + e.message, true)),
  sessionNoAppt: () => go('find', { sessionMode: true, q: '' }),
  statusFilter: d => { st.statusFilter = d.v; st.flaggedOnly = false; render(); },
  flagged: () => { st.flaggedOnly = !st.flaggedOnly; st.statusFilter = ''; render(); },

  register: () => openForm('Register new person', 'Quick fields first. The rest can be completed later.', [
    { n: 'NationalID', l: 'National ID (9 digits)', show: v => !v.noId, hint: v => v.NationalID && v.NationalID.length === 9 ? (P.validId(v.NationalID) ? '✓ ID is correct' : '✗ This ID is not correct. Check the digits.') : '' },
    { n: 'noId', l: 'No ID yet (use a temporary ID)', t: 'check' },
    { n: 'FullName', l: 'Full name', req: true, wide: true },
    { n: 'Phone', l: 'Phone', t: 'tel', req: true },
    { n: 'Address', l: 'Address', req: true },
    { n: 'Branch', l: 'Branch', t: 'radio', list: 'Branch', req: true, v: st.branch || lists().Branch[0] },
    { n: 'arrivedNow', l: 'The person is here now (add to the waiting queue)', t: 'check', v: true },
    ...BEN_EXTRA, ...limbFields([]), ...BEN_LATER
  ], v => {
    v.Limbs = limbsFromVals(v);
    const r = apply(P.register(S, v), 'Register', v.NationalID || 'temporary ID');
    if (v.arrivedNow && r.visitId) go('today'); else go('ben', { benId: r.NationalID });
    return 'Registered ' + r.NationalID + (r.temp ? ' (temporary ID)' : '') + (r.visitId ? ' · added to the queue' : '');
  }, 'Register'),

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
    openForm('What happened today', who(visit.NationalID) + ` · arrived ${esc(P.hhmm(visit.CreatedAt))}` + (done.length || prevWork.length ? `<br><span class="muted">Already saved: ${esc(done.concat(prevWork).join(', '))}. Tick only what is new.</span>` : ''), [
      { n: 'SessionTypes', l: 'Sessions', t: 'chips', list: () => lists().SessionTypes.filter(x => !done.includes(x)), wide: true },
      { n: 'MHPSSFormat', l: 'MHPSS format', t: 'radio', list: 'MHPSSFormat', v: 'Individual', show: v => v.SessionTypes.includes('MHPSS session') },
      { n: 'roles', l: 'Staff involved', t: 'chips', list: 'Roles', v: P.asList(visit.StaffInvolved), wide: true },
      { n: 'StaffNames', l: 'Who', t: 'chips', wide: true, list: v => v.roles.flatMap(staffOf), show: v => v.roles.length > 0, v: P.asList(visit.StaffNames) },
      { n: 'workType', l: 'Device work', t: 'radio', list: () => ['None'].concat(lists().WorkType), v: 'None', wide: true },
      limbPick(bv, v => v.workType !== 'None'),
      { n: 'Components', l: 'Components used', t: 'chips', list: 'Components', wide: true, show: v => v.workType !== 'None' && v.workType !== 'Maintenance', req: false },
      { n: 'DeviceSource', l: 'Device source', t: 'radio', list: 'DeviceSource', v: 'HI', show: v => v.workType !== 'None' },
      { n: 'Item', l: 'Item / details', show: v => v.workType !== 'None' },
      { n: 'CertificateArchived', l: 'Certificate archived', t: 'check', show: v => v.workType !== 'None' },
      { n: 'Phase', l: 'Prosthesis type', t: 'radio', list: 'Phase', v: visit.Phase || bv.ben.lastPhase || '', hint: v => v.workType === 'New prosthesis' ? 'Required for a new prosthesis' : 'Temporary or Definitive, if it applies' },
      { t: 'h', l: 'Assessment', show: v => v.SessionTypes.includes('Assessment') && !hasA },
      { n: 'AssessedBy', l: 'Assessed by', t: 'radio', list: v => v.StaffNames.length ? v.StaffNames : (S.cfg.staff || []).map(s => s.name), show: v => v.SessionTypes.includes('Assessment') && !hasA },
      { n: 'AssessOutcome', l: 'Outcome', t: 'select', list: 'AssessOutcome', show: v => v.SessionTypes.includes('Assessment') && !hasA },
      { n: 'Action', l: 'Action (decision)', t: 'select', list: 'AssessAction', req: true, show: v => v.SessionTypes.includes('Assessment') && !hasA },
      { n: 'SurgerySinceLast', l: 'Surgery since last assessment?', t: 'radio', list: 'YesNo', show: v => v.SessionTypes.includes('Assessment') && !hasA && bv.assessments.some(P.isLive) },
      { n: 'SurgeryType', l: 'Surgery type', t: 'select', list: 'SurgeryType', show: v => v.SurgerySinceLast === 'Yes' },
      { n: 'SurgeryDate', l: 'Surgery date', t: 'date', show: v => v.SurgerySinceLast === 'Yes' },
      { n: 'SurgeryLimbs', l: 'Which limb had the surgery?', t: 'chips', list: bv.limbs.map(l => l.Limb), wide: true, show: v => v.SurgerySinceLast === 'Yes' && bv.limbs.length > 1 },
      ...bv.limbs.map((l, i) => ({ n: 'al' + i, l: l.Limb + ' · level now', t: 'select', list: () => P.levelList(S, l.Limb), v: l.LevelNow || '', show: v => v.SessionTypes.includes('Assessment') && !hasA })),
      { t: 'html', html: () => `<p class="note warn wide">No limbs recorded for this person yet. Add them in Edit details so each limb's level is kept.</p>`, show: v => v.SessionTypes.includes('Assessment') && !hasA && !bv.limbs.length },
      { t: 'h', l: 'More' },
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
      if (st.view === 'find') go('today');
      return 'Saved' + (r.department ? ' · ' + r.department : '') + (r.assessId ? ' · assessment added' : '') + (r.workIds.length ? ' · device work added' + (r.workIds.length > 1 ? ' (' + r.workIds.length + ' rows, one per limb)' : '') : '');
    });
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
    openForm('Device work', who(d.id) + '<br><span class="muted">For work done during a visit, use "Tick what happened" instead.</span>', [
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
