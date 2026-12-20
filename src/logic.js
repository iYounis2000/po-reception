/**
 * P&O Reception — business rules (v4, web app).
 * Same rules as the v3.3 Apps Script app, but pure functions over the data kept in memory,
 * so everything is instant and works offline.
 *
 * Rules: National ID is the key · one event = one row · nothing deleted (Status = Voided)
 *        · calculated fields are never typed.
 */

export const APP_VERSION = '4.3.11';
export const TZ = 'Asia/Gaza';

/* ───────────── Collections (one per table) ───────────── */
export const COLL = {
  bens: 'beneficiaries', visits: 'visits', assess: 'assessments', appts: 'appointments',
  work: 'deviceWork', refs: 'referrals', closures: 'closures', docs: 'documents'
};
// row-ID field and date field of each event table
export const EVENTS = {
  visits: { id: 'VisitID', prefix: 'V', date: 'VisitDate', label: 'Visit' },
  assess: { id: 'AssessID', prefix: 'A', date: 'AssessDate', label: 'Assessment' },
  appts: { id: 'ApptID', prefix: 'AP', date: 'ApptDate', label: 'Appointment' },
  work: { id: 'WorkID', prefix: 'W', date: 'WorkDate', label: 'Device work' },
  refs: { id: 'RefID', prefix: 'R', date: 'RefDate', label: 'Referral' },
  closures: { id: 'ClosureID', prefix: 'C', date: 'ClosureDate', label: 'Closure' },
  docs: { id: 'DocID', prefix: 'D', date: 'DocDate', label: 'Document' }
};

export const BEN_FIELDS = ['NationalID', 'FullName', 'Phone', 'Phone2', 'Address', 'Branch', 'RegDate',
  'Governorate', 'Gender', 'DateOfBirth', 'BirthYear', 'AgeAtReg', 'AgeGroupAtReg', 'Limbs', 'LimbSummary', 'ReferralSource', 'GeneralAssessmentInSurveyCTO', 'AssignedPhysio',
  'DocsFolder', 'Notes', 'RecordStatus', 'CreatedAt', 'UpdatedAt'];
export const COMPLETE_FIELDS = ['Gender', 'DateOfBirth', 'Limbs', 'ReferralSource', 'GeneralAssessmentInSurveyCTO'];
// one record per limb on the person: { Limb, Cause (cause of injury, from the list), CauseDetail (old free text), Level, AmputationDate, HospitalName }
export const LIMB_FIELDS = ['Limb', 'Cause', 'CauseDetail', 'Level', 'AmputationDate', 'HospitalName'];
export const FIELD_BRANCH = 'In the field';
// device work types that are a new prosthesis (old rows: "New prosthesis"; v4.3: "Temporary prosthesis TT" …)
export const isNewProsthesis = t => t === 'New prosthesis' || /^(Temporary|Definitive) prosthesis\b/i.test(String(t || ''));
export const phaseOfType = t => (String(t || '').match(/^(Temporary|Definitive) prosthesis/i) || [])[1] || '';
export const isRepairType = t => t === 'Repair' || t === 'Repair prosthesis';
export const isMaintType = t => t === 'Maintenance' || t === 'Maintain prosthesis';

export const DEFAULT_LISTS = {
  Branch: ['KH', 'ZW', 'In the field'],
  Governorate: ['North Gaza', 'Gaza', 'Deir al-Balah', 'Khan Yunis', 'Rafah'],
  Center: ['Nahla', 'Other'],
  Phase: ['Temporary', 'Definitive'],
  Donor: ['BMZ YPP', 'GFFO', 'Mofa Lux AVR', 'CDCS_2024'],
  SessionTypes: ['Assessment', 'Casting / Measurement', 'Fitting', 'Adjustment', 'Pre-prosthetic training',
    'Post-prosthetic training', 'Gait training', 'Physiotherapy', 'MHPSS session'],
  MHPSSFormat: ['Individual', 'Group', 'Integrated'],
  Roles: ['P&O technician', 'Technical Officer', 'Physio', 'MHPSS'],
  AssessOutcome: ['Eligible', 'Not eligible now', 'Needs review'],
  AssessAction: ['Start casting', 'Waiting list', 'Pre-prosthetic training first', 'Repair', 'Refer out', 'Out of criteria', 'Other'],
  SurgeryType: ['Stump revision', 'Re-amputation', 'Other'],
  Limb: ['Right leg', 'Left leg', 'Right arm', 'Left arm'],
  Cause: ['Bombing', 'Shelling', 'Gunshot', 'Diabetes', 'Cancer', 'Born without limb', 'Nerve injury', 'Other'],
  LegLevel: ['Partial foot', 'Ankle (Syme)', 'Below knee', 'Knee disarticulation', 'Above knee', 'Hip disarticulation', 'Other'],
  ArmLevel: ['Partial hand', 'Wrist disarticulation', 'Below elbow', 'Elbow disarticulation', 'Above elbow', 'Shoulder disarticulation', 'Other'],
  Gender: ['Male', 'Female'],
  WorkType: ['Temporary prosthesis TT', 'Temporary prosthesis TF', 'Definitive prosthesis TT', 'Definitive prosthesis TF', 'Repair prosthesis', 'Maintain prosthesis'],
  VisitOutcome: ['Referred to another organisation', 'Eligible – casting next session', 'Continuing with us', 'Referred to pre-prosthetic sessions', 'Other'],
  DeviceSource: ['HI', 'External'],
  Components: ['Liner', 'Socket', 'Foot', 'Knee joint', 'Pylon', 'Adapter', 'Cotton cap', 'Suspension sleeve'],
  ClosureReason: ['Comfortable with old prosthesis', 'Received prosthesis from another organization', 'Moved away',
    'Not reachable', 'Medical reason', 'Deceased', 'Other'],
  ApptSlot: ['Morning', 'Midday'],
  ApptPurpose: ['Assessment', 'Casting / Measurement', 'Fitting', 'Delivery', 'Training', 'Repair', 'Follow-up'],
  DocType: ['Hospital report', 'ID', 'Photo', 'Other'],
  RefDirection: ['In', 'Out', 'Internal'],
  RefOutcome: ['Pending', 'Successful', 'Failed', 'Abandoned'],
  RefOrganization: ['HI/MDR', 'MSF Belgium', 'ICRC', 'Hamad', 'UK-Med', 'Jordanian Hospital'],
  ReferralSource: [],
  YesNo: ['Yes', 'No']
};
export const DEFAULT_DEPT = {
  'Assessment': 'P&O', 'Casting / Measurement': 'P&O', 'Fitting': 'P&O', 'Adjustment': 'P&O',
  'Pre-prosthetic training': 'Rehabilitation', 'Post-prosthetic training': 'Rehabilitation', 'Gait training': 'Rehabilitation',
  'Physiotherapy': 'Rehabilitation', 'MHPSS session': 'MHPSS'
};
export const DEFAULT_STAFF = [
  { name: 'Muhammad', role: 'P&O technician' }, { name: 'Wissam', role: 'P&O technician' }, { name: 'Zainab', role: 'P&O technician' },
  { name: 'Hiba', role: 'Technical Officer' }, { name: 'Fadi', role: 'Physio' }, { name: 'Saja', role: 'Physio' }
];
export const DEFAULT_SETTINGS = { FlagDays: 30, ChildAgeUnder: 18, DefaultCenter: 'Nahla', DefaultDonor: 'BMZ YPP' };
export const CFG_VERSION = 43;
/** Settings saved by an older version get the v4.3 lists once (third branch, new device work types). Returns the changed lists, or null. */
export function upgradeConfig(cfg) {
  if (Number((cfg.settings || {}).CfgVersion) >= CFG_VERSION) return null;
  const L = Object.assign({}, cfg.lists);
  if (!(L.Branch || []).includes(FIELD_BRANCH)) L.Branch = (L.Branch || []).concat(FIELD_BRANCH);
  if (!(L.WorkType || []).some(isNewProsthesis) || (L.WorkType || []).includes('New prosthesis')) L.WorkType = DEFAULT_LISTS.WorkType.slice();
  ['Cause', 'VisitOutcome', 'Governorate'].forEach(k => { if (!L[k] || !L[k].length) L[k] = DEFAULT_LISTS[k].slice(); });
  return { lists: L, settings: Object.assign({}, cfg.settings, { CfgVersion: CFG_VERSION }) };
}

export function defaultConfig() {
  return { lists: JSON.parse(JSON.stringify(DEFAULT_LISTS)), deptMap: Object.assign({}, DEFAULT_DEPT),
    staff: DEFAULT_STAFF.map(s => Object.assign({}, s)), settings: Object.assign({}, DEFAULT_SETTINGS) };
}

/* ───────────── Helpers ───────────── */
export class UserError extends Error {}
const err = m => { throw new UserError(m); };

export function today() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}
export function hhmm(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return '';
  return new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
}
export function ymd(v) {
  if (v === null || v === undefined) return '';
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); // dd/mm/yyyy
  if (m) return m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
  return s;
}
const isYmd = s => /^\d{4}-\d{2}-\d{2}$/.test(s);
const realDate = s => { const m = s.split('-').map(Number); const d = new Date(Date.UTC(m[0], m[1] - 1, m[2])); return d.getUTCMonth() === m[1] - 1 && d.getUTCDate() === m[2]; };
/** Day / Month / Year boxes → { DateOfBirth, BirthYear }. Year alone is allowed. */
export function dobFromParts(d, m, y) {
  d = String(d || '').trim(); m = String(m || '').trim(); y = String(y || '').trim();
  if (!d && !m && !y) return { DateOfBirth: '', BirthYear: '' };
  if (!/^(19|20)\d{2}$/.test(y)) err('Date of birth: write the year with 4 digits (for example 1985).');
  if (!d && !m) return { DateOfBirth: '', BirthYear: y };
  if (!/^\d{1,2}$/.test(d) || !/^\d{1,2}$/.test(m)) err('Date of birth: fill Day and Month as numbers, or leave both empty if only the year is known.');
  if (Number(m) < 1 || Number(m) > 12) err('Date of birth: month must be 1 to 12.');
  const s = y + '-' + m.padStart(2, '0') + '-' + d.padStart(2, '0');
  if (!realDate(s)) err('Date of birth: day ' + d + ' does not exist in month ' + m + '.');
  return { DateOfBirth: s, BirthYear: y };
}
export function daysBetween(a, b) { // b - a
  const p = s => { const m = ymd(s).split('-').map(Number); return Date.UTC(m[0], m[1] - 1, m[2]); };
  return Math.round((p(b) - p(a)) / 86400000);
}
export function addDays(day, n) {
  const m = day.split('-').map(Number);
  return new Date(Date.UTC(m[0], m[1] - 1, m[2] + n)).toISOString().slice(0, 10);
}
export const asList = v => Array.isArray(v) ? v.map(x => String(x).trim()).filter(Boolean)
  : String(v || '').split(',').map(x => x.trim()).filter(Boolean);
const uniq = a => a.filter((x, i) => a.indexOf(x) === i);
export const blank = v => v === '' || v === null || v === undefined;
export const isLive = r => r && r.Status !== 'Voided';
export const normId = id => String(id ?? '').trim().toUpperCase();
export const isTempId = id => /^T-\d{4,}$/.test(String(id));
export function normName(s) {
  return String(s || '').toLowerCase()
    .replace(/[إأآا]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/[\u064B-\u0652]/g, '')
    .replace(/\s+/g, ' ').trim();
}

/** Palestinian / Israeli ID: 9 digits with check digit. */
export function validId(id) {
  id = String(id).trim();
  if (!/^\d{9}$/.test(id)) return false;
  let s = 0;
  for (let i = 0; i < 9; i++) { let d = Number(id[i]) * ((i % 2) + 1); if (d > 9) d -= 9; s += d; }
  return s % 10 === 0;
}

/** Row IDs made on the device, safe offline: V-261217-K3F9 (date + 4 random letters/digits). */
const ALPH = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
/** The same on every device for one person on one day, so two devices that open the same visit offline make one row, not two.
 *  Taken already (a voided visit that day): -2, -3 … in the same order on every device. */
export function dayId(prefix, date, key, exists) {
  let r = '';
  for (let i = 0; i < 8; i++) { // each letter from its own hash of the key, always 0 or more: 8 letters = a million million IDs per day
    let h = 2166136261; for (const ch of i + '|' + key) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
    h ^= h >>> 16; h = Math.imul(h, 2246822507); h ^= h >>> 13; h = Math.imul(h, 3266489909); h ^= h >>> 16;
    r += ALPH[(h >>> 0) % ALPH.length];
  }
  const base = prefix + '-' + ymd(date).replace(/-/g, '').slice(2) + '-' + r;
  for (let n = 1; ; n++) { const id = n === 1 ? base : base + '-' + n; if (!exists || !exists(id)) return id; }
}
export function newId(prefix, date, exists) {
  const d = ymd(date).replace(/-/g, '').slice(2);
  for (;;) {
    let r = '';
    const a = new Uint32Array(4); crypto.getRandomValues(a);
    a.forEach(x => { r += ALPH[x % ALPH.length]; });
    const id = prefix + '-' + d + '-' + r;
    if (!exists || !exists(id)) return id;
  }
}
export function newTempId(exists) {
  for (;;) {
    const a = new Uint32Array(1); crypto.getRandomValues(a);
    const id = 'T-' + String(a[0] % 1000000).padStart(6, '0');
    if (!exists(id)) return id;
  }
}

/* ───────────── The data store (in memory, filled from Firestore) ───────────── */
export function emptyStore() {
  const S = { cfg: defaultConfig() };
  Object.keys(COLL).forEach(k => { S[k] = new Map(); });
  return S;
}
export const rows = (S, k) => Array.from(S[k].values());
const L = S => S.cfg.lists;
const setting = (S, k) => (S.cfg.settings && !blank(S.cfg.settings[k])) ? S.cfg.settings[k] : DEFAULT_SETTINGS[k];
export const staffRole = S => Object.fromEntries((S.cfg.staff || []).map(s => [s.name, s.role]));

/** Lists of which a row can hold several values, saved as "a, b". A comma inside one of these values would split it, so Settings refuses it. */
export const MULTI = { Staff: 'Staff', SessionTypes: 'Session types', Components: 'Components', Limb: 'Limb', Roles: 'Roles' };
export function noCommas(listName, values) {
  const bad = MULTI[listName] && values.find(v => v.includes(','));
  if (bad) err(MULTI[listName] + ': "' + bad + '" has a comma, which would split it in two. Write it without the comma.');
}
/** The value must be in the list. kept = what the row already has: a value that was taken off the list (former staff, an old donor) may stay on its old rows. */
function checkList(S, listName, value, label, kept) {
  if (blank(value)) return;
  const list = (listName === 'Staff' ? (S.cfg.staff || []).map(s => s.name) : L(S)[listName]) || [];
  const old = [].concat(kept ?? []).flatMap(k => MULTI[listName] ? asList(k) : [String(k).trim()]);
  (Array.isArray(value) || MULTI[listName] ? asList(value) : [String(value).trim()]).forEach(v => { if (!list.includes(v) && !old.includes(v)) err((label || listName) + ': "' + v + '" is not in the lists. Add it in Settings → Lists.'); });
}

export function department(S, types) {
  const set = new Set(asList(types).map(t => S.cfg.deptMap[t]).filter(Boolean));
  if (set.has('P&O') && set.has('Rehabilitation')) return 'Both';
  if (set.has('P&O')) return 'P&O';
  if (set.has('Rehabilitation')) return 'Rehabilitation';
  if (set.has('MHPSS')) return 'MHPSS';
  return '';
}

/* ───────────── Two people on the same record ───────────── */
/** One way to write a value, to compare it: empty = not filled, a list = its text, and the order of the names inside an object does not matter. */
function plain(v) {
  if (v === undefined || v === null || v === '' || v === false) return '';
  if (Array.isArray(v)) return v.every(x => typeof x !== 'object') ? v.join(', ') : v.map(plain).join(';');
  if (typeof v === 'object') return '{' + Object.keys(v).sort().filter(k => plain(v[k]) !== '').map(k => k + '=' + plain(v[k])).join('|') + '}';
  return String(v);
}
export const sameValue = (a, b) => plain(a) === plain(b);
/** Only what is different in the new row: { set: {field: value}, remove: [fields] }. Saving only this keeps what other devices changed in the same row. */
export function changesOnly(before, after) {
  const set = {};
  Object.keys(after).forEach(k => { if (after[k] !== undefined && !sameValue(before[k], after[k])) set[k] = after[k]; });
  return { set, remove: Object.keys(before).filter(k => before[k] !== undefined && after[k] === undefined) };
}
const FIELD_NAMES = { DoneBy: 'Done by', FileURL: 'Link', FileName: 'Name', GeneralAssessmentInSurveyCTO: 'SurveyCTO general assessment', InSurveyCTO: 'Entered in SurveyCTO', LimbLevels: 'Limb levels', Phase: 'Prosthesis type', SessionTypes: 'What was done', StaffNames: 'Staff', ApptDate: 'Date', ApptSlot: 'Time', VisitDate: 'Date', WorkDate: 'Date' };
const fieldName = f => FIELD_NAMES[f] || f.replace(/([a-z])([A-Z])/g, (m, a, b) => a + ' ' + b.toLowerCase());
const shown = v => Array.isArray(v) && v.some(x => x && x.Limb) ? limbText(v) : plain(v) || '(empty)';
/** An edit form that was open while the row changed on another device.
 *  opened = the row when the form opened; now = the row as it is; was / vals = the form when it opened / when Save was pressed.
 *  Not touched in the form → the other person's value is kept. Both changed it → a message; pressing Save again (known) keeps the form's value. */
export function mergeEdit(opened, now, was, vals, known) {
  const out = Object.assign({}, vals), clash = [];
  Object.keys(vals).forEach(f => {
    if (sameValue(now[f], opened[f]) || sameValue(vals[f], now[f])) return;
    if (sameValue(vals[f], was[f])) { out[f] = now[f] ?? ''; return; }
    if (f in known && sameValue(known[f], now[f])) return;
    known[f] = now[f]; clash.push(fieldName(f) + ' is now "' + shown(now[f]) + '" (you have "' + shown(vals[f]) + '")');
  });
  if (clash.length) err('Someone else changed this while you had it open: ' + clash.join('; ') + '. Press Save again to keep yours, or Cancel to keep theirs.');
  return out;
}

/* ───────────── Age & gender (saved on each row) ───────────── */
export function ageAt(b, day) {
  day = ymd(day);
  if (!isYmd(day)) return '';
  const dob = ymd(b.DateOfBirth);
  if (isYmd(dob)) {
    let age = Number(day.slice(0, 4)) - Number(dob.slice(0, 4));
    if (day.slice(5) < dob.slice(5)) age--;
    return age < 0 ? '' : age;
  }
  const y = String(b.BirthYear || '').trim();
  if (/^(19|20)\d{2}$/.test(y)) { const a = Number(day.slice(0, 4)) - Number(y); return a < 0 ? '' : a; }
  return '';
}
export const ageGroup = (S, age) => age === '' || age === null || age === undefined ? '' : (Number(age) < Number(setting(S, 'ChildAgeUnder')) ? 'Child' : 'Adult');
export function demo(S, b, day) { const age = ageAt(b, day); return { Gender: b.Gender || '', AgeAtEvent: age, AgeGroup: ageGroup(S, age) }; }

export function missingFields(b) {
  return COMPLETE_FIELDS.filter(f => f === 'DateOfBirth' ? (blank(b.DateOfBirth) && blank(b.BirthYear))
    : f === 'Limbs' ? (!limbsOf(b).length || limbsOf(b).some(l => !l.Cause || (needsLevel(l) && !l.Level))) : blank(b[f]));
}

/* ───────────── Limbs (one record per limb) ───────────── */
export const isArm = limb => /arm/i.test(String(limb));
export const levelList = (S, limb) => (isArm(limb) ? L(S).ArmLevel : L(S).LegLevel) || [];
export const needsLevel = l => l.Cause !== 'Nerve injury';
/** Old free-text cause (and the v4.1 "Condition") → the cause-of-injury list. The old text is kept in CauseDetail. */
export function causeFrom(condition, text) {
  if (condition && condition !== 'Amputation') return { Cause: condition, CauseDetail: text || '' };
  const t = String(text || '').trim();
  if (!t) return { Cause: '', CauseDetail: '' };
  const k = [[/bomb|blast|explos|air ?strike|missile|rocket|قصف جوي|صاروخ|انفجار/i, 'Bombing'], [/shell|artiller|tank|قذيف|مدفع/i, 'Shelling'],
    [/gun|shot|bullet|sniper|رصاص|طلق|قنص/i, 'Gunshot'], [/diabet|سكر/i, 'Diabetes'], [/cancer|tumou?r|sarcoma|سرطان|ورم/i, 'Cancer'],
    [/congenital|born without|خلقي/i, 'Born without limb'], [/nerve|عصب/i, 'Nerve injury']].find(([re]) => re.test(t));
  return { Cause: k ? k[1] : 'Other', CauseDetail: k && t.length <= 12 ? '' : t };
}
function normLimb(l) {
  if (!('Condition' in l) && (l.Cause === undefined || l.Cause === '' || DEFAULT_LISTS.Cause.includes(l.Cause) || 'CauseDetail' in l)) return l;
  const o = Object.assign({}, l); delete o.Condition;
  Object.assign(o, 'CauseDetail' in l ? {} : causeFrom(l.Condition, l.Cause));
  return o;
}
/** The person's limbs. Records saved before v4.1 (one Side + one level) are read as limbs; v4.1 Condition + free-text cause are read as Cause of injury. */
export function limbsOf(b) {
  if (Array.isArray(b.Limbs)) return b.Limbs.map(normLimb);
  if (!b.Side && !b.AmputationLevel) return [];
  const lvl = b.AmputationLevel === 'Bilateral' ? '' : (b.AmputationLevel || '');
  const part = /elbow|hand|wrist|shoulder/i.test(lvl) ? 'arm' : 'leg';
  const sides = b.Side === 'Both' || b.AmputationLevel === 'Bilateral' ? ['Right', 'Left'] : [b.Side || 'Right'];
  return sides.map(sd => Object.assign({ Limb: sd + ' ' + part, Level: lvl, AmputationDate: b.AmputationDate || '', HospitalName: b.HospitalName || '' }, causeFrom('', b.Cause)));
}
export const limbText = limbs => limbs.map(l => l.Limb + ': ' + ([l.Level, l.Cause].filter(Boolean).join(', ') || 'level not set')).join('; ');
/** Bilateral = both legs, or both arms. */
export function limbGroup(limbs) {
  const legs = limbs.filter(l => !isArm(l.Limb)).length, arms = limbs.filter(l => isArm(l.Limb)).length;
  if (!limbs.length) return 'Limbs not recorded';
  if (limbs.length === 1) return 'One limb';
  if (legs === 2 && !arms) return 'Both legs';
  if (arms === 2 && !legs) return 'Both arms';
  return limbs.length + ' limbs (arm and leg)';
}
function validateLimbs(S, limbs, was) {
  if (!Array.isArray(limbs)) err('Limbs must be a list.');
  const seen = new Set();
  return limbs.map(x => {
    const l = {};
    LIMB_FIELDS.forEach(f => { l[f] = String(x[f] ?? '').trim(); });
    if (!l.Limb) err('Choose which limb.');
    const old = (was || []).find(o => o.Limb === l.Limb) || {};
    checkList(S, 'Limb', l.Limb, 'Limb', old.Limb);
    if (seen.has(l.Limb)) err(l.Limb + ' is entered twice.');
    seen.add(l.Limb);
    if ('Condition' in x && !('CauseDetail' in x)) Object.assign(l, causeFrom(x.Condition, x.Cause));
    // Cause of injury: a value from the list (an old value no longer in the list is kept as it is)
    if (l.Level && l.Level !== old.Level && !levelList(S, l.Limb).includes(l.Level)) err(l.Limb + ': "' + l.Level + '" is not ' + (isArm(l.Limb) ? 'an arm' : 'a leg') + ' level.');
    if (l.AmputationDate) {
      l.AmputationDate = ymd(l.AmputationDate);
      if (!isYmd(l.AmputationDate)) err(l.Limb + ': date of amputation is not a valid date.');
      if (l.AmputationDate > today()) err(l.Limb + ': date of amputation is in the future.');
    }
    return l;
  });
}
/** Each limb with its level on a day: the latest assessment on or before that day that gave a level, else the level at registration. */
export function limbsOn(S, b, day) {
  day = day || today();
  const as = rows(S, 'assess').filter(a => isLive(a) && a.NationalID === b.NationalID && a.AssessDate <= day && Array.isArray(a.LimbLevels))
    .sort((x, y) => x.AssessDate.localeCompare(y.AssessDate) || String(x.CreatedAt).localeCompare(String(y.CreatedAt)));
  return limbsOf(b).map(l => {
    let now = l.Level, since = '';
    as.forEach(a => { const e = a.LimbLevels.find(z => z.Limb === l.Limb); if (e && e.Level) { now = e.Level; since = a.AssessDate; } });
    return Object.assign({}, l, { LevelNow: now, LevelChangedOn: now !== l.Level ? since : '' });
  });
}

/* ───────────── Changes ───────────── */
// Each action returns { writes: [[coll, id, data], ...], result } — the caller saves them (to memory + Firestore).
const nowIso = () => new Date().toISOString();

export function findBen(S, id) { const b = S.bens.get(normId(id)); return b && b.Status !== 'Moved' ? b : null; }
function requireBen(S, id) { return findBen(S, id) || err('No person with ID ' + id + '. Register them first.'); }

/** Everyone who matches: the screen decides how many to show, and says so. */
export function search(S, q) {
  q = String(q || '').trim();
  if (q.length < 2) return [];
  const digits = /^[\dTt-]+$/.test(q);
  const nq = normName(q), dq = q.replace(/\D/g, '');
  return rows(S, 'bens').filter(b => b.Status !== 'Moved').filter(r => digits
    ? (r.NationalID.includes(q.toUpperCase()) || (dq.length >= 3 && String(r.Phone || '').replace(/\D/g, '').includes(dq)))
    : normName(r.FullName).includes(nq));
}

function validateBen(S, r, was) {
  was = was || {};
  checkList(S, 'Gender', r.Gender, '', was.Gender);
  if (r.Limbs !== undefined) { r.Limbs = validateLimbs(S, r.Limbs, was.Limbs); r.LimbSummary = limbText(r.Limbs); }
  checkList(S, 'Branch', r.Branch, '', was.Branch);
  if (r.Branch === FIELD_BRANCH) { if (blank(r.Governorate)) err('In the field: choose the governorate.'); checkList(S, 'Governorate', r.Governorate, '', was.Governorate); }
  else if (r.Branch) r.Governorate = '';
  checkList(S, 'YesNo', r.GeneralAssessmentInSurveyCTO, 'General assessment in SurveyCTO');
  if (r.BirthYear && !/^(19|20)\d{2}$/.test(String(r.BirthYear))) err('Birth year must be 4 digits.');
  if (!blank(r.DateOfBirth)) {
    const dob = ymd(r.DateOfBirth);
    if (!isYmd(dob) || !realDate(dob)) err('Date of birth is not a valid date. Check the day and month.');
    if (dob > today()) err('Date of birth is in the future.');
    if (dob < '1900-01-01') err('Date of birth is too early. Please check it.');
    r.DateOfBirth = dob; r.BirthYear = dob.slice(0, 4);
  }
}

const EDITABLE_BEN = BEN_FIELDS.filter(f => !['NationalID', 'RegDate', 'AgeAtReg', 'AgeGroupAtReg', 'LimbSummary', 'RecordStatus', 'CreatedAt', 'UpdatedAt'].includes(f)).concat('RegBranch', 'RegDate');

export function register(S, d) {
  ['FullName', 'Phone', 'Address', 'Branch'].forEach(f => { if (!String(d[f] || '').trim()) err({ FullName: 'Name', Phone: 'Phone', Address: 'Address', Branch: 'Branch' }[f] + ' is required.'); });
  let id = normId(d.NationalID);
  if (!id) {
    if (!d.noId) err('Enter the National ID, or tick "No ID yet" to use a temporary ID.');
    id = newTempId(x => S.bens.has(x));
  } else if (!validId(id)) err('National ID ' + id + ' is not correct (check digit). Please check the 9 digits.');
  const ex = S.bens.get(id);
  if (ex && ex.Status !== 'Moved') err('ID ' + id + ' is already registered (' + ex.FullName + ').');
  const t = today(), now = nowIso();
  const rec = { NationalID: id, RegDate: t, CreatedAt: now, UpdatedAt: now };
  EDITABLE_BEN.forEach(f => { if (f !== 'Limbs' && f !== 'RegDate' && !blank(d[f])) rec[f] = String(d[f]).trim(); });
  rec.Limbs = Array.isArray(d.Limbs) ? d.Limbs : [];
  validateBen(S, rec);
  const age = ageAt(rec, t);
  rec.AgeAtReg = age; rec.AgeGroupAtReg = ageGroup(S, age);
  rec.RegBranch = rec.Branch; // can be corrected in Edit details; counted as a new beneficiary here, also if they move later
  rec.RecordStatus = missingFields(rec).length ? 'Incomplete' : 'Complete';
  const writes = [[COLL.bens, id, rec]];
  let visitId = '';
  if (d.arrivedNow) {
    const tmp = Object.assign({}, S, { bens: new Map(S.bens).set(id, rec) });
    const v = addVisit(tmp, { NationalID: id, Branch: rec.Branch });
    writes.push(...v.writes); visitId = v.result;
  }
  return { writes, result: { NationalID: id, visitId, temp: isTempId(id) } };
}

/** Edit a person. When gender or date of birth changes, their rows get gender/age again, each from its own date. */
export function updateBen(S, id, changes) {
  const b = requireBen(S, id);
  const ch = {};
  Object.keys(changes || {}).forEach(k => { if (EDITABLE_BEN.includes(k)) ch[k] = typeof changes[k] === 'string' ? changes[k].trim() : changes[k]; });
  if (ch.FullName === '' || ch.Phone === '') err('Name and phone cannot be empty.');
  if (ch.RegBranch) checkList(S, 'Branch', ch.RegBranch, 'Registered at', [b.RegBranch, b.Branch]); else delete ch.RegBranch;
  if (ch.RegDate) ch.RegDate = pastDate(ch.RegDate, 'Registered on'); else delete ch.RegDate;
  const merged = Object.assign({}, b, ch);
  if (!Array.isArray(merged.Limbs)) merged.Limbs = limbsOf(b); // old one-side records become limb records
  ['AmputationLevel', 'Side', 'Cause', 'AmputationDate', 'HospitalName'].forEach(k => { delete merged[k]; });
  if ('DateOfBirth' in ch && blank(ch.DateOfBirth) && !('BirthYear' in ch)) merged.BirthYear = b.DateOfBirth ? '' : b.BirthYear;
  validateBen(S, merged, Object.assign({}, b, { Limbs: limbsOf(b) }));
  const demoChanged = ['Gender', 'DateOfBirth', 'BirthYear'].some(k => String(merged[k] || '') !== String(b[k] || ''));
  if (demoChanged || merged.RegDate !== b.RegDate) { const age = ageAt(merged, merged.RegDate); merged.AgeAtReg = age; merged.AgeGroupAtReg = ageGroup(S, age); }
  merged.RecordStatus = missingFields(merged).length ? 'Incomplete' : 'Complete';
  merged.UpdatedAt = nowIso();
  const writes = [[COLL.bens, b.NationalID, merged]];
  // moving branch: what happened before stays counted where it happened (rows saved before v4.3.7 get their branch written now)
  if (merged.Branch !== b.Branch && b.Branch) {
    if (!merged.RegBranch) merged.RegBranch = b.Branch;
    ['refs', 'closures'].forEach(k => rows(S, k).filter(r => r.NationalID === b.NationalID && !r.Branch).forEach(r => writes.push([COLL[k], r[EVENTS[k].id], Object.assign({}, r, { Branch: b.Branch })])));
    rows(S, 'assess').filter(a => a.NationalID === b.NationalID && !a.Branch && !S.visits.get(a.VisitID)).forEach(a => writes.push([COLL.assess, a.AssessID, Object.assign({}, a, { Branch: b.Branch })]));
  }
  if (demoChanged) {
    [['visits', 'VisitDate'], ['work', 'WorkDate']].forEach(([k, dcol]) => rows(S, k).filter(r => r.NationalID === b.NationalID).forEach(r => {
      const dm = demo(S, merged, r[dcol]);
      if (dm.Gender !== r.Gender || String(dm.AgeAtEvent) !== String(r.AgeAtEvent) || dm.AgeGroup !== r.AgeGroup)
        writes.push([COLL[k], r[EVENTS[k].id], Object.assign({}, r, dm)]);
    }));
  }
  return { writes, result: merged.RecordStatus, changes: diff(b, merged) };
}

/* ── Visits & assessments ── */
/** The person's appointment that day: still Scheduled, or else marked No-show by mistake. */
const apptOn = (S, id, day) => ['Scheduled', 'No-show'].map(s => rows(S, 'appts').find(a => a.Status === s && a.NationalID === id && a.ApptDate === day)).find(Boolean);
/** The branch a row is counted in: where it happened. Rows saved before v4.3.7 without their own branch:
 *  an assessment takes its visit's branch; a referral or discharge the person's branch; a new beneficiary the registration branch. */
export function branchOf(S, k, r) {
  if (!r) return '';
  if (k === 'bens') return r.RegBranch || r.Branch || '';
  if (r.Branch) return r.Branch;
  if (k === 'assess') { const v = S.visits.get(r.VisitID); if (v && v.Branch) return v.Branch; }
  return (S.bens.get(r.NationalID) || {}).Branch || '';
}
/** The appointment was kept: Attended, linked to the visit, at the branch where the visit happened. */
const attended = (ap, visitId, branch) => [COLL.appts, ap.ApptID, Object.assign({}, ap, { Status: 'Attended', LinkedVisitID: visitId }, branch ? { Branch: branch } : {})];
/** A visit on the day of a scheduled appointment is that appointment, also when it was opened with "New visit" and not "Check in". */
export function addVisit(S, v) {
  const b = requireBen(S, v.NationalID);
  const date = ymd(v.VisitDate || today());
  if (date > today()) err('A visit cannot be in the future.');
  const same = rows(S, 'visits').find(r => isLive(r) && r.NationalID === b.NationalID && r.VisitDate === date);
  const ap = v.LinkedApptID || (same && same.LinkedApptID) ? null : apptOn(S, b.NationalID, date);
  if (ap) v = Object.assign({}, v, { LinkedApptID: ap.ApptID, Phase: v.Phase || (L(S).Phase.includes(ap.Phase) ? ap.Phase : '') });
  if (same) { // one visit per person per day
    const writes = ap ? [attended(ap, same.VisitID, same.Branch)] : [];
    let cur = same;
    if (v.LinkedApptID && !same.LinkedApptID) { cur = Object.assign({}, same, { LinkedApptID: v.LinkedApptID }); writes.push([COLL.visits, same.VisitID, cur]); }
    if (hasWork(v)) { const c = completeVisit(withRow(S, 'visits', cur), same.VisitID, v); writes.push(...c.writes); }
    return { writes, result: same.VisitID };
  }
  const branch = v.Branch || b.Branch, from = S.appts.get(v.LinkedApptID) || {};
  checkList(S, 'Branch', branch, '', [b.Branch, from.Branch]); checkList(S, 'Phase', v.Phase, 'Prosthesis type', from.Phase);
  const visitId = dayId('V', date, b.NationalID, x => S.visits.has(x));
  const row = Object.assign({
    VisitID: visitId, NationalID: b.NationalID, VisitDate: date, Branch: branch,
    Center: v.Center || setting(S, 'DefaultCenter'), Phase: v.Phase || '', Donor: v.Donor || setting(S, 'DefaultDonor'),
    SessionTypes: '', StaffInvolved: '', StaffNames: '', MHPSSFormat: '', Department: '',
    LinkedApptID: v.LinkedApptID || '', Notes: v.Notes || '', Status: 'OK', CreatedAt: nowIso()
  }, demo(S, b, date));
  const writes = [[COLL.visits, visitId, row]];
  if (ap) writes.push(attended(ap, visitId, branch));
  if (hasWork(v)) writes.push(...completeVisit(withRow(S, 'visits', row), visitId, v).writes);
  return { writes, result: visitId };
}
function withRow(S, k, row) { const m = new Map(S[k]); m.set(row[EVENTS[k].id], row); return Object.assign({}, S, { [k]: m }); }
const hasWork = d => asList(d.SessionTypes).length > 0 || !!(d.work && d.work.WorkType);

/** Tick what happened on a visit. Adds the Assessment row (Assessment ticked) and Device work row (repair, new prosthesis…). */
export function completeVisit(S, visitId, d) {
  const v = S.visits.get(visitId) || err('Visit not found.');
  if (!isLive(v)) err('This visit is voided.');
  // "Assessment" stays ticked only while the visit has a live assessment
  const hasLiveA = rows(S, 'assess').some(a => isLive(a) && a.VisitID === visitId);
  const types = uniq(asList(v.SessionTypes).filter(t => t !== 'Assessment' || hasLiveA).concat(asList(d.SessionTypes)));
  const work = d.work && d.work.WorkType ? d.work : null;
  const hadWork = rows(S, 'work').some(w => isLive(w) && w.LinkedVisitID === visitId);
  if (d.VisitOutcome) checkList(S, 'VisitOutcome', d.VisitOutcome, 'Visit outcome', v.VisitOutcome);
  if (!types.length && !work && !hadWork && !d.VisitOutcome && !v.VisitOutcome) err('Tick what happened (a session type or device work), or choose the visit outcome.');
  checkList(S, 'SessionTypes', types, 'Session type', v.SessionTypes);
  checkList(S, 'Staff', asList(d.StaffNames), 'Staff', v.StaffNames);
  checkList(S, 'Roles', asList(d.StaffInvolved), 'Staff role', v.StaffInvolved);
  const names = uniq(asList(v.StaffNames).concat(asList(d.StaffNames)));
  const roleOf = staffRole(S);
  const roles = uniq(asList(v.StaffInvolved).concat(asList(d.StaffInvolved)).concat(names.map(n => roleOf[n]).filter(Boolean)));
  let fmt = '';
  if (types.includes('MHPSS session')) { fmt = d.MHPSSFormat || v.MHPSSFormat || 'Individual'; checkList(S, 'MHPSSFormat', fmt, 'MHPSS format', v.MHPSSFormat); }
  checkList(S, 'Donor', d.Donor, '', v.Donor); checkList(S, 'Phase', d.Phase, 'Prosthesis type', v.Phase);
  const nv = Object.assign({}, v, {
    SessionTypes: types.join(', '), StaffInvolved: roles.join(', '), StaffNames: names.join(', '), MHPSSFormat: fmt,
    Department: department(S, types) || (work || hadWork ? 'P&O' : '')
  });
  if (d.Donor) nv.Donor = d.Donor;
  if (d.Phase) nv.Phase = d.Phase;
  if (d.VisitOutcome) { nv.VisitOutcome = d.VisitOutcome; nv.OutcomeAt = nowIso(); }
  if (d.Notes) nv.Notes = v.Notes ? v.Notes + ' | ' + d.Notes : d.Notes;
  const b = requireBen(S, v.NationalID);
  if (blank(v.AgeGroup) || blank(v.Gender)) Object.assign(nv, demo(S, b, v.VisitDate));
  const writes = [[COLL.visits, visitId, nv]];
  let workId = '', assessId = '', workIds = [];
  if (work) {
    const w = addDeviceWork(S, Object.assign({}, work, {
      NationalID: v.NationalID, WorkDate: v.VisitDate, Branch: v.Branch, Donor: nv.Donor,
      Phase: work.Phase || nv.Phase, LinkedVisitID: visitId
    }), v);
    writes.push(...w.writes); workId = w.result; workIds = w.ids;
  }
  if (types.includes('Assessment')) {
    const has = rows(S, 'assess').find(a => isLive(a) && a.VisitID === visitId);
    if (has) {
      if (asList(d.SessionTypes).includes('Assessment')) err('This visit already has an assessment, saved a moment ago on another device. Untick Assessment here, save, then use Edit on that assessment to add what is missing.');
      assessId = has.AssessID;
    }
    else {
      const a = d.assessment || {};
      if (!a.Action) err('Assessment ticked: choose the Action (the decision after the assessment).');
      checkList(S, 'AssessAction', a.Action, 'Action'); checkList(S, 'AssessOutcome', a.AssessOutcome, 'Outcome');
      checkList(S, 'Staff', a.AssessedBy, 'Assessed by'); checkList(S, 'Staff', a.Physio, 'Physio'); checkList(S, 'SurgeryType', a.SurgeryType, 'Surgery type');
      const mine = limbsOf(b).map(l => l.Limb);
      const levels = (Array.isArray(a.LimbLevels) ? a.LimbLevels : []).filter(x => x && x.Level).map(x => {
        if (!mine.includes(x.Limb)) err(x.Limb + ' is not one of this person\'s limbs. Add it in Edit details first.');
        if (!levelList(S, x.Limb).includes(x.Level)) err(x.Limb + ': "' + x.Level + '" is not in the level list.');
        return { Limb: x.Limb, Level: x.Level };
      });
      const sLimbs = asList(a.SurgeryLimbs);
      sLimbs.forEach(x => { if (!mine.includes(x)) err('Surgery: ' + x + ' is not one of this person\'s limbs.'); });
      if (a.SurgerySinceLast === 'Yes' && !a.SurgeryType) err('Surgery since last assessment = Yes: choose the surgery type.');
      if (a.SurgerySinceLast === 'Yes' && mine.length > 1 && !sLimbs.length) err('Surgery since last assessment = Yes: tick which limb had the surgery.');
      assessId = dayId('A', v.VisitDate, visitId, x => S.assess.has(x)); // one per visit, also from two devices offline
      writes.push([COLL.assess, assessId, {
        AssessID: assessId, VisitID: visitId, NationalID: v.NationalID, AssessDate: v.VisitDate, Branch: v.Branch || b.Branch || '',
        Phase: nv.Phase || '', Donor: nv.Donor || '', AssessedBy: a.AssessedBy || '', Physio: a.Physio || '', AssessOutcome: a.AssessOutcome || '',
        Diagnosis: String(a.Diagnosis || '').trim(),
        Action: a.Action, SurgerySinceLast: a.SurgerySinceLast || '', SurgeryDate: ymd(a.SurgeryDate || ''),
        SurgeryType: a.SurgeryType || '', SurgeryLimbs: a.SurgerySinceLast === 'Yes' ? (sLimbs.length ? sLimbs : mine).join(', ') : '',
        LimbLevels: levels, CurrentAmputationLevel: limbText(levels), Notes: a.Notes || '',
        Status: 'OK', CreatedAt: nowIso()
      }]);
    }
  }
  const newAction = assessId && !rows(S, 'assess').some(a => a.AssessID === assessId) ? (d.assessment || {}).Action : '';
  const why = d.VisitOutcome && isReferOut(d.VisitOutcome) ? d.VisitOutcome : isReferOut(newAction) ? 'Assessment: ' + newAction : '';
  const refW = referFromVisit(S, nv, why, d.referral);
  writes.push(...refW);
  return { writes, result: { visitId, assessId, workId, workIds, department: nv.Department, refId: refW.length ? refW[0][1] : '' } };
}

/** Finish a visit: the outcome after the session (from the editable Visit outcome list). */
export function setVisitOutcome(S, visitId, outcome, notes, referral) {
  const v = S.visits.get(visitId) || err('Visit not found.');
  if (!isLive(v)) err('This visit is voided.');
  if (!outcome) err('Choose the visit outcome.');
  checkList(S, 'VisitOutcome', outcome, 'Visit outcome');
  const nv = Object.assign({}, v, { VisitOutcome: outcome, OutcomeAt: nowIso() });
  if (notes) nv.Notes = v.Notes ? v.Notes + ' | ' + notes : notes;
  const refW = referFromVisit(S, nv, isReferOut(outcome) ? outcome : '', referral);
  return { writes: [[COLL.visits, visitId, nv]].concat(refW), result: refW.length ? refW[0][1] : true };
}
/** Has this person ever had a P&O assessment? (rule: everyone sees P&O at least once) */
export function hasAssessment(S, id) { return rows(S, 'assess').some(a => isLive(a) && a.NationalID === id); }
export function neverAssessed(S) {
  const seen = new Set(rows(S, 'assess').filter(isLive).map(a => a.NationalID));
  return rows(S, 'bens').filter(b => b.Status !== 'Moved' && !seen.has(b.NationalID));
}

/* ── Appointments ── */
export function addAppointment(S, a) {
  const b = requireBen(S, a.NationalID);
  const date = ymd(a.ApptDate);
  if (!isYmd(date)) err('Choose the appointment date.');
  if (date < today()) err('The appointment date is in the past.');
  if (!a.Purpose) err('Choose the purpose.');
  checkList(S, 'ApptPurpose', a.Purpose, 'Purpose'); checkList(S, 'ApptSlot', a.ApptSlot, 'Time'); checkList(S, 'Phase', a.Phase, 'Prosthesis type');
  const branch = a.Branch || b.Branch; checkList(S, 'Branch', branch, '', b.Branch);
  if (rows(S, 'appts').some(r => r.NationalID === b.NationalID && r.ApptDate === date && r.Status === 'Scheduled'))
    err(b.FullName + ' already has an appointment on ' + date + '.');
  const id = newId('AP', date, x => S.appts.has(x));
  return { writes: [[COLL.appts, id, {
    ApptID: id, NationalID: b.NationalID, ApptDate: date, ApptSlot: a.ApptSlot || '', Branch: branch,
    Purpose: a.Purpose, Phase: a.Phase || '', Status: 'Scheduled', LinkedVisitID: '', Notes: a.Notes || '', CreatedAt: nowIso()
  }]], result: id };
}

/** Arrived: creates (or reuses) today's visit, marks the appointment Attended, links both. */
export function arrived(S, apptId) {
  const ap = S.appts.get(apptId) || err('Appointment not found.');
  if (ap.Status !== 'Scheduled') err('This appointment is already ' + ap.Status + '.');
  if (ap.ApptDate !== today()) err('Same-day rule: this appointment is for ' + ap.ApptDate + '. Record a session without appointment instead.');
  const v = addVisit(S, { NationalID: ap.NationalID, Branch: ap.Branch, Phase: ap.Phase, LinkedApptID: apptId });
  const branch = (S.visits.get(v.result) || {}).Branch || ap.Branch; // the visit may be open already, at another branch
  return { writes: v.writes.concat([attended(ap, v.result, branch)]), result: v.result };
}

/** Change a scheduled appointment (date, time, purpose, branch, prosthesis type, notes). */
export function updateAppointment(S, apptId, a) {
  const ap = S.appts.get(apptId) || err('Appointment not found.');
  if (ap.Status !== 'Scheduled') err('Only a scheduled appointment can be changed (this one is ' + ap.Status + ').');
  const b = requireBen(S, ap.NationalID);
  const date = ymd(a.ApptDate);
  if (!isYmd(date)) err('Choose the appointment date.');
  if (date < today()) err('The appointment date is in the past.');
  if (!a.Purpose) err('Choose the purpose.');
  checkList(S, 'ApptPurpose', a.Purpose, 'Purpose', ap.Purpose); checkList(S, 'ApptSlot', a.ApptSlot, 'Time', ap.ApptSlot); checkList(S, 'Phase', a.Phase, 'Prosthesis type', ap.Phase);
  const branch = a.Branch || ap.Branch || b.Branch; checkList(S, 'Branch', branch, '', [ap.Branch, b.Branch]);
  if (rows(S, 'appts').some(r => r.ApptID !== apptId && r.NationalID === b.NationalID && r.ApptDate === date && r.Status === 'Scheduled'))
    err(b.FullName + ' already has another appointment on ' + date + '.');
  const moved = date !== ap.ApptDate;
  return { writes: [[COLL.appts, apptId, Object.assign({}, ap, { ApptDate: date, ApptSlot: a.ApptSlot || '', Branch: branch, Purpose: a.Purpose, Phase: a.Phase || '',
    Notes: a.Notes || '', UpdatedAt: nowIso() }, moved ? { CalledAt: '', CalledBy: '', MovedFrom: ap.ApptDate } : {})]], result: moved };
}
/** Tomorrow's calls: tick that the person was called about their appointment. */
export function markCalled(S, apptId, called, who) {
  const ap = S.appts.get(apptId) || err('Appointment not found.');
  return { writes: [[COLL.appts, apptId, Object.assign({}, ap, called ? { CalledAt: nowIso(), CalledBy: who || '' } : { CalledAt: '', CalledBy: '' })]], result: !!called };
}
export function callsFor(S, day) {
  return rows(S, 'appts').filter(a => a.Status === 'Scheduled' && a.ApptDate === day).map(a => {
    const b = S.bens.get(a.NationalID) || {};
    return Object.assign({}, a, { FullName: b.FullName || a.NationalID, Phone: b.Phone || '', Phone2: b.Phone2 || '', Governorate: b.Governorate || '' });
  }).sort((x, y) => String(x.Branch).localeCompare(String(y.Branch)) || String(x.ApptSlot).localeCompare(String(y.ApptSlot)) || String(x.FullName).localeCompare(String(y.FullName)));
}

export function cancelAppointment(S, apptId, note) {
  const ap = S.appts.get(apptId) || err('Appointment not found.');
  if (ap.Status !== 'Scheduled') err('Only scheduled appointments can be cancelled.');
  return { writes: [[COLL.appts, apptId, Object.assign({}, ap, { Status: 'Cancelled', Notes: [ap.Notes, note].filter(Boolean).join(' | ') })]], result: true };
}

/** Scheduled appointments from earlier days → No-show, or Attended when the person did have a visit that day.
 *  Call it only with up-to-date data: each write replaces the whole row. */
export function noShowWrites(S) {
  const t = today();
  return rows(S, 'appts').filter(r => r.Status === 'Scheduled' && r.ApptDate < t).flatMap(r => {
    const v = rows(S, 'visits').find(x => isLive(x) && (!x.LinkedApptID || x.LinkedApptID === r.ApptID) && x.NationalID === r.NationalID && x.VisitDate === r.ApptDate);
    return v ? [[COLL.visits, v.VisitID, Object.assign({}, v, { LinkedApptID: r.ApptID })], attended(r, v.VisitID, v.Branch)]
      : [[COLL.appts, r.ApptID, Object.assign({}, r, { Status: 'No-show' })]];
  });
}

/* ── Device work ── */
const limbWork = t => isNewProsthesis(t) || isRepairType(t) || isMaintType(t); // must say which limb when the person's limbs are recorded
export function addDeviceWork(S, w, visit) {
  const b = requireBen(S, w.NationalID), from = visit || {};
  if (!w.WorkType) err('Choose the work type.');
  checkList(S, 'WorkType', w.WorkType, 'Work type'); checkList(S, 'DeviceSource', w.DeviceSource, 'Device source');
  checkList(S, 'Donor', w.Donor, '', from.Donor); checkList(S, 'Branch', w.Branch, '', [b.Branch, from.Branch]); checkList(S, 'Phase', w.Phase, 'Prosthesis type', from.Phase); checkList(S, 'Staff', w.DoneBy, 'Done by');
  const phase = phaseOfType(w.WorkType) || w.Phase || '';
  if (w.WorkType === 'New prosthesis' && !phase) err('New prosthesis: choose Temporary or Definitive.');
  const comps = asList(w.Components);
  checkList(S, 'Components', comps, 'Component');
  if (w.WorkType === 'Maintenance' && comps.length) err('Maintenance is a small fix with no components. Choose Repair if components were used.');
  const date = ymd(w.WorkDate || today());
  if (date > today()) err('Device work cannot be in the future.');
  // one row per limb: a person with two legs who gets two prostheses = two rows (prostheses and people are counted apart)
  const limbsNow = limbsOn(S, b, date);
  const chosen = uniq(asList(w.Limbs).concat(asList(w.Limb)));
  chosen.forEach(x => { if (!limbsNow.some(l => l.Limb === x)) err(x + ' is not one of this person\'s limbs. Add it in Edit details first.'); });
  if (!chosen.length && limbsNow.length && limbWork(w.WorkType)) err(w.WorkType + ': tick which limb' + (limbsNow.length > 1 ? '(s)' : '') + ' it is for.');
  const per = chosen.length ? chosen : [''];
  const ids = [];
  const writes = per.map(limb => {
    const id = newId('W', date, x => S.work.has(x) || ids.includes(x));
    ids.push(id);
    const ln = limbsNow.find(l => l.Limb === limb);
    return [COLL.work, id, Object.assign({
      WorkID: id, NationalID: b.NationalID, WorkDate: date, Branch: w.Branch || b.Branch,
      Center: w.Center || setting(S, 'DefaultCenter'), Phase: phase, Donor: w.Donor || setting(S, 'DefaultDonor'),
      WorkType: w.WorkType, DoneBy: w.DoneBy || '', Received: String(w.Received || '').trim(), Limb: limb, LimbLevel: ln ? (ln.LevelNow || '') : '',
      DeviceSource: w.DeviceSource || 'HI', Components: comps.join(', '), Quantity: chosen.length ? 1 : (Number(w.Quantity) || 1),
      Item: w.Item || '', CertificateArchived: w.CertificateArchived === true, LinkedVisitID: w.LinkedVisitID || '',
      Notes: w.Notes || '', Status: 'OK', CreatedAt: nowIso()
    }, demo(S, b, date))];
  });
  return { writes, result: ids[0], ids };
}

/** Edit one device work row (one limb). Phase comes from the type; limb level and age are worked out again for the date. */
export function updateDeviceWork(S, workId, w) {
  const r = S.work.get(workId) || err('Device work not found.');
  if (!isLive(r)) err('This device work is voided.');
  const b = requireBen(S, r.NationalID);
  if (!w.WorkType) err('Choose the work type.');
  checkList(S, 'WorkType', w.WorkType, 'Work type', r.WorkType); checkList(S, 'DeviceSource', w.DeviceSource, 'Device source', r.DeviceSource);
  checkList(S, 'Donor', w.Donor, '', r.Donor); checkList(S, 'Branch', w.Branch, '', r.Branch); checkList(S, 'Phase', w.Phase, 'Prosthesis type', r.Phase); checkList(S, 'Staff', w.DoneBy, 'Done by', r.DoneBy);
  const comps = asList(w.Components); checkList(S, 'Components', comps, 'Component', r.Components);
  const date = ymd(w.WorkDate || r.WorkDate);
  if (!isYmd(date)) err('Date is not valid.');
  if (date > today()) err('Device work cannot be in the future.');
  const limbsNow = limbsOn(S, b, date);
  const limb = String(w.Limb || '').trim();
  if (limb && !limbsNow.some(l => l.Limb === limb)) err(limb + ' is not one of this person\'s limbs.');
  if (!limb && limbsNow.length && limbWork(w.WorkType)) err(w.WorkType + ': choose which limb it is for.');
  if (limb && limb !== r.Limb && rows(S, 'work').some(x => x.WorkID !== workId && isLive(x) && x.NationalID === r.NationalID && x.WorkDate === date && x.WorkType === w.WorkType && x.Limb === limb))
    err('There is already ' + w.WorkType + ' for ' + limb + ' on ' + date + '.');
  const ln = limbsNow.find(l => l.Limb === limb);
  const phase = phaseOfType(w.WorkType) || w.Phase || '';
  const nr = Object.assign({}, r, {
    WorkDate: date, Branch: w.Branch || r.Branch, Donor: w.Donor || r.Donor, WorkType: w.WorkType, Phase: phase, DoneBy: w.DoneBy || '',
    Received: String(w.Received || '').trim(), Limb: limb, LimbLevel: ln ? (ln.LevelNow || '') : '', DeviceSource: w.DeviceSource || r.DeviceSource || 'HI',
    Components: w.WorkType === 'Maintenance' ? '' : comps.join(', '), Item: w.Item || '', CertificateArchived: w.CertificateArchived === true,
    Notes: w.Notes || '', UpdatedAt: nowIso()
  }, demo(S, b, date));
  const changed = Object.keys(nr).filter(k => k !== 'UpdatedAt' && String(nr[k] ?? '') !== String(r[k] ?? '')).map(k => k + ': ' + (r[k] ?? '') + ' → ' + nr[k]);
  return { writes: [[COLL.work, workId, nr]], result: changed };
}

/* ── Edit any record on the person's page. Each returns { writes, result: [list of 'Field: old → new'] } (the list goes to the change log). ── */
const diff = (a, b) => Object.keys(b).filter(k => !['UpdatedAt', 'LimbLevels', 'Limbs'].includes(k) && !sameValue(a[k], b[k])).map(k => k + ': ' + (a[k] ?? '') + ' → ' + (b[k] ?? ''));
function liveRow(S, k, id) { const r = S[k].get(id) || err(EVENTS[k].label + ' not found.'); if (!isLive(r)) err('This ' + EVENTS[k].label.toLowerCase() + ' is voided.'); return r; }
function pastDate(v, label) { const d = ymd(v); if (!isYmd(d) || !realDate(d)) err(label + ': date is not valid.'); if (d > today()) err(label + ' cannot be in the future.'); return d; }

/** The roles on a visit after its staff were edited: the roles of the staff now, and the saved roles that did not come from someone who was taken off.
 *  With former staff on the visit (their role is not known any more) all saved roles stay. */
function rolesAfter(S, v, names) {
  const roleOf = staffRole(S), now = names.map(n => roleOf[n]).filter(Boolean);
  const gone = names.every(n => roleOf[n]) ? asList(v.StaffNames).filter(n => !names.includes(n)).map(n => roleOf[n]) : [];
  return uniq(asList(v.StaffInvolved).filter(r => !gone.includes(r)).concat(now));
}
/** Visit: date, branch, what was done, staff, MHPSS format, donor, prosthesis type, outcome, notes. A new date moves its assessment and device work too. */
export function updateVisit(S, id, d) {
  const v = liveRow(S, 'visits', id);
  const b = requireBen(S, v.NationalID);
  const date = pastDate(d.VisitDate || v.VisitDate, 'Visit');
  if (date !== v.VisitDate && rows(S, 'visits').some(x => x.VisitID !== id && isLive(x) && x.NationalID === v.NationalID && x.VisitDate === date)) err(b.FullName + ' already has a visit on ' + date + '.');
  const types = uniq(asList(d.SessionTypes)); checkList(S, 'SessionTypes', types, 'Session type', v.SessionTypes);
  const names = uniq(asList(d.StaffNames)); checkList(S, 'Staff', names, 'Staff', v.StaffNames);
  checkList(S, 'Branch', d.Branch, '', v.Branch); checkList(S, 'Donor', d.Donor, '', v.Donor); checkList(S, 'Phase', d.Phase, 'Prosthesis type', v.Phase); checkList(S, 'VisitOutcome', d.VisitOutcome, 'Visit outcome', v.VisitOutcome);
  const roles = rolesAfter(S, v, names);
  const hasWork = rows(S, 'work').some(w => isLive(w) && w.LinkedVisitID === id);
  if (!types.includes('Assessment') && rows(S, 'assess').some(a => isLive(a) && a.VisitID === id)) err('This visit has an assessment. Void the assessment first if Assessment was ticked by mistake.');
  let fmt = '';
  if (types.includes('MHPSS session')) { fmt = d.MHPSSFormat || v.MHPSSFormat || 'Individual'; checkList(S, 'MHPSSFormat', fmt, 'MHPSS format', v.MHPSSFormat); }
  const nv = Object.assign({}, v, { VisitDate: date, Branch: d.Branch || v.Branch, SessionTypes: types.join(', '), StaffNames: names.join(', '),
    StaffInvolved: roles.join(', '), MHPSSFormat: fmt,
    Department: department(S, types) || (hasWork ? 'P&O' : ''), Donor: d.Donor || v.Donor, Phase: d.Phase || '', VisitOutcome: d.VisitOutcome || '', Notes: d.Notes || '', UpdatedAt: nowIso() }, demo(S, b, date));
  if (nv.VisitOutcome && !v.VisitOutcome) nv.OutcomeAt = nowIso();
  const writes = [[COLL.visits, id, nv]];
  if (nv.VisitOutcome !== v.VisitOutcome && isReferOut(nv.VisitOutcome)) writes.push(...referFromVisit(S, nv, nv.VisitOutcome, d.referral));
  // a new date or branch moves its assessment and device work too (counted where and when the visit happened)
  if (date !== v.VisitDate || nv.Branch !== v.Branch) {
    rows(S, 'assess').filter(a => isLive(a) && a.VisitID === id).forEach(a => writes.push([COLL.assess, a.AssessID, Object.assign({}, a, { AssessDate: date, Branch: nv.Branch })]));
    rows(S, 'work').filter(w => isLive(w) && w.LinkedVisitID === id).forEach(w => writes.push([COLL.work, w.WorkID, Object.assign({}, w, { WorkDate: date, Branch: nv.Branch }, demo(S, b, date))]));
  }
  // a new date: the appointment of the old day was not kept by this visit; one on the new day is
  if (date !== v.VisitDate) {
    const old = S.appts.get(v.LinkedApptID);
    if (old && old.Status === 'Attended' && old.LinkedVisitID === id && old.ApptDate !== date) {
      writes.push([COLL.appts, old.ApptID, Object.assign({}, old, { Status: old.ApptDate < today() ? 'No-show' : 'Scheduled', LinkedVisitID: '' })]);
      nv.LinkedApptID = '';
    }
    const ap = apptOn(S, v.NationalID, date);
    if (ap && !nv.LinkedApptID) { nv.LinkedApptID = ap.ApptID; writes.push(attended(ap, id, nv.Branch)); }
  } else if (nv.Branch !== v.Branch) {
    const ap = S.appts.get(v.LinkedApptID);
    if (ap && ap.Status === 'Attended' && ap.LinkedVisitID === id) writes.push([COLL.appts, ap.ApptID, Object.assign({}, ap, { Branch: nv.Branch })]);
  }
  return { writes, result: diff(v, nv) };
}

/** Assessment: who, physio, diagnosis, outcome, action, surgery, level of each limb, notes. */
export function updateAssessment(S, id, a) {
  const r = liveRow(S, 'assess', id);
  const b = requireBen(S, r.NationalID);
  if (!a.Action) err('Choose the Action (the decision after the assessment).');
  checkList(S, 'AssessAction', a.Action, 'Action', r.Action); checkList(S, 'AssessOutcome', a.AssessOutcome, 'Outcome', r.AssessOutcome);
  checkList(S, 'Staff', a.AssessedBy, 'Assessed by', r.AssessedBy); checkList(S, 'Staff', a.Physio, 'Physio', r.Physio); checkList(S, 'SurgeryType', a.SurgeryType, 'Surgery type', r.SurgeryType);
  const mine = limbsOf(b).map(l => l.Limb);
  const levels = (Array.isArray(a.LimbLevels) ? a.LimbLevels : []).filter(x => x && x.Level).map(x => {
    if (!mine.includes(x.Limb)) err(x.Limb + ' is not one of this person\'s limbs.');
    if (!levelList(S, x.Limb).includes(x.Level) && !(r.LimbLevels || []).some(o => o.Limb === x.Limb && o.Level === x.Level)) err(x.Limb + ': "' + x.Level + '" is not in the level list.');
    return { Limb: x.Limb, Level: x.Level };
  });
  const sLimbs = asList(a.SurgeryLimbs);
  if (a.SurgerySinceLast === 'Yes' && !a.SurgeryType) err('Surgery = Yes: choose the surgery type.');
  const nr = Object.assign({}, r, { AssessedBy: a.AssessedBy || '', Physio: a.Physio || '', Diagnosis: String(a.Diagnosis || '').trim(), AssessOutcome: a.AssessOutcome || '',
    Action: a.Action, SurgerySinceLast: a.SurgerySinceLast || '', SurgeryType: a.SurgerySinceLast === 'Yes' ? a.SurgeryType || '' : '', SurgeryDate: a.SurgerySinceLast === 'Yes' ? ymd(a.SurgeryDate || '') : '',
    SurgeryLimbs: a.SurgerySinceLast === 'Yes' ? (sLimbs.length ? sLimbs : mine).join(', ') : '', LimbLevels: levels, CurrentAmputationLevel: limbText(levels), Notes: a.Notes || '', UpdatedAt: nowIso() });
  return { writes: [[COLL.assess, id, nr]], result: diff(r, nr) };
}

/** Any appointment that is not voided: date, time, purpose, branch, prosthesis type, status, notes. The status stays true to the visits:
 *  Attended needs a visit that day (they are linked); any other status frees the visit it was linked to. */
export function updatePastAppointment(S, id, a) {
  const ap = S.appts.get(id) || err('Appointment not found.');
  if (ap.Status === 'Voided') err('This appointment is voided.');
  checkList(S, 'ApptPurpose', a.Purpose, 'Purpose', ap.Purpose); checkList(S, 'ApptSlot', a.ApptSlot, 'Time', ap.ApptSlot);
  checkList(S, 'Branch', a.Branch, '', ap.Branch); checkList(S, 'Phase', a.Phase, 'Prosthesis type', ap.Phase);
  const date = ymd(a.ApptDate || ap.ApptDate), status = a.Status || ap.Status, t = today();
  if (!isYmd(date) || !realDate(date)) err('Date is not valid.');
  if (!['Scheduled', 'Attended', 'No-show', 'Cancelled'].includes(status)) err('Choose Scheduled, Attended, No-show or Cancelled.');
  const nr = Object.assign({}, ap, { ApptDate: date, Purpose: a.Purpose || ap.Purpose, ApptSlot: a.ApptSlot || '', Branch: a.Branch || ap.Branch, Phase: a.Phase ?? ap.Phase ?? '',
    Status: status, Notes: a.Notes || '', UpdatedAt: nowIso() });
  const writes = [[COLL.appts, id, nr]];
  const moved = date !== ap.ApptDate, linked = S.visits.get(ap.LinkedVisitID);
  if (moved || status !== ap.Status) {
    if (status === 'Scheduled' && date < t) err('Scheduled is for today or later. For a past date choose Attended, No-show or Cancelled.');
    if ((status === 'Attended' || status === 'No-show') && date > t) err(status + ' cannot be in the future. Choose Scheduled or Cancelled.');
    if (status === 'Scheduled' && rows(S, 'appts').some(r => r.ApptID !== id && r.NationalID === ap.NationalID && r.ApptDate === date && r.Status === 'Scheduled')) err('There is already another appointment on ' + date + '.');
    let visit = null;
    if (status === 'Attended') {
      visit = rows(S, 'visits').find(v => isLive(v) && v.NationalID === ap.NationalID && v.VisitDate === date);
      if (!visit) err('Attended needs a visit on ' + date + ', and there is none. Record the visit first, or change the date of their visit with Edit.');
      const other = S.appts.get(visit.LinkedApptID);
      if (other && other.ApptID !== id && other.Status === 'Attended') err('The visit on ' + date + ' already belongs to another appointment.');
      if (visit.LinkedApptID !== id) writes.push([COLL.visits, visit.VisitID, Object.assign({}, visit, { LinkedApptID: id })]);
    }
    if (linked && linked !== visit && linked.LinkedApptID === id) writes.push([COLL.visits, linked.VisitID, Object.assign({}, linked, { LinkedApptID: '' })]);
    nr.LinkedVisitID = visit ? visit.VisitID : '';
    if (visit) nr.Branch = visit.Branch || nr.Branch; // counted where the visit happened
    if (moved && status === 'Scheduled') Object.assign(nr, { CalledAt: '', CalledBy: '', MovedFrom: ap.ApptDate });
  } else if (status === 'Attended' && isLive(linked) && nr.Branch !== ap.Branch && nr.Branch !== linked.Branch) err('An attended appointment counts at the branch of its visit. Change the branch of the visit with Edit.');
  return { writes, result: diff(ap, nr) };
}

export function updateDocument(S, id, d) {
  const r = liveRow(S, 'docs', id);
  if (!d.DocType) err('Choose the document type.');
  checkList(S, 'DocType', d.DocType, 'Document type', r.DocType);
  if (!String(d.FileURL || '').trim()) err('Paste the link to the file.');
  const nr = Object.assign({}, r, { DocType: d.DocType, DocDate: pastDate(d.DocDate || r.DocDate, 'Document'), FileName: d.FileName || '', FileURL: String(d.FileURL).trim(), Notes: d.Notes || '', UpdatedAt: nowIso() });
  return { writes: [[COLL.docs, id, nr]], result: diff(r, nr) };
}

export function updateClosure(S, id, c) {
  const r = liveRow(S, 'closures', id);
  if (!c.Reason) err('Choose the discharge reason.');
  checkList(S, 'ClosureReason', c.Reason, 'Reason', r.Reason);
  checkList(S, 'Branch', c.Branch, '', branchOf(S, 'closures', r));
  const nr = Object.assign({}, r, { Branch: c.Branch || branchOf(S, 'closures', r), ClosureDate: pastDate(c.ClosureDate || r.ClosureDate, 'Discharge'), Reason: c.Reason, Notes: c.Notes || '', UpdatedAt: nowIso() });
  return { writes: [[COLL.closures, id, nr]], result: diff(r, nr) };
}

/* ── Referrals, closures, documents ── */
export function addReferral(S, r) {
  const b = requireBen(S, r.NationalID);
  if (!r.Direction || !String(r.Organization || '').trim()) err('Direction and organization are required.');
  checkList(S, 'RefDirection', r.Direction, 'Direction');
  const date = ymd(r.RefDate || today());
  const id = newId('R', date, x => S.refs.has(x));
  const branch = r.Branch || b.Branch || ''; checkList(S, 'Branch', branch, '', b.Branch);
  return { writes: [[COLL.refs, id, {
    RefID: id, NationalID: b.NationalID, RefDate: date, Branch: branch, Direction: r.Direction, Organization: String(r.Organization).trim(),
    FocalPoint: r.FocalPoint || '', Reason: r.Reason || '', Outcome: 'Pending', OutcomeDate: '', InSurveyCTO: '',
    Notes: r.Notes || '', LinkedVisitID: r.LinkedVisitID || '', Status: 'OK', CreatedAt: nowIso()
  }]], result: id };
}
/** A visit outcome or assessment action that sends the person to another organisation. */
export const isReferOut = x => /another organi[sz]ation|refer(red)? out/i.test(String(x || ''));
/** The referral a visit made (saved with it when the outcome or the assessment action is "refer out"). */
export const visitReferral = (S, visitId) => rows(S, 'refs').find(r => isLive(r) && r.LinkedVisitID === visitId);
/** Referral rows for a visit whose outcome / assessment action is "refer out" and that has none yet. Empty when not needed. */
function referFromVisit(S, v, why, ref) {
  if (!why || visitReferral(S, v.VisitID)) return [];
  ref = ref || {};
  if (!String(ref.Organization || '').trim()) err(why + ': choose the organisation the person is referred to. It is saved in Referrals as Pending.');
  const dl = L(S).RefDirection || [];
  const dir = dl.includes('Out') || !dl.length ? 'Out' : (dl.find(x => /out/i.test(x)) || 'Out');
  return addReferral(S, { NationalID: v.NationalID, RefDate: v.VisitDate, Branch: v.Branch || undefined, Direction: dir, Organization: ref.Organization,
    FocalPoint: ref.FocalPoint, Reason: ref.Reason || why, Notes: ref.Notes, LinkedVisitID: v.VisitID }).writes;
}
/** Visits marked "referred to another organisation" (or assessment action "Refer out") with no referral saved: they were saved before v4.3.11. */
export function missingReferrals(S) {
  const outs = rows(S, 'refs').filter(r => isLive(r) && r.Direction !== 'In');
  const act = new Map(); rows(S, 'assess').filter(a => isLive(a) && isReferOut(a.Action)).forEach(a => act.set(a.VisitID, a.Action));
  return rows(S, 'visits').filter(v => isLive(v) && (isReferOut(v.VisitOutcome) || act.has(v.VisitID)))
    .filter(v => !outs.some(r => r.LinkedVisitID === v.VisitID || (r.NationalID === v.NationalID && String(r.RefDate) >= String(v.VisitDate))))
    .map(v => Object.assign({}, v, { FullName: (S.bens.get(v.NationalID) || {}).FullName || v.NationalID, Why: isReferOut(v.VisitOutcome) ? v.VisitOutcome : 'Assessment: ' + act.get(v.VisitID) }))
    .sort((a, b) => String(b.VisitDate).localeCompare(String(a.VisitDate)));
}
export function setReferralOutcome(S, refId, d) {
  const r = S.refs.get(refId) || err('Referral not found.');
  if (!isLive(r)) err('This referral is voided.');
  if (!d.Outcome || d.Outcome === 'Pending') err('Choose Successful, Failed or Abandoned.');
  checkList(S, 'RefOutcome', d.Outcome, 'Outcome'); checkList(S, 'YesNo', d.InSurveyCTO);
  const nr = Object.assign({}, r, { Outcome: d.Outcome, OutcomeDate: ymd(d.OutcomeDate || today()) });
  if (d.InSurveyCTO) nr.InSurveyCTO = d.InSurveyCTO;
  if (d.Notes) nr.Notes = r.Notes ? r.Notes + ' | ' + d.Notes : d.Notes;
  return { writes: [[COLL.refs, refId, nr]], result: true };
}
/** Edit any referral (date, organization, outcome …). Outcome back to Pending clears the outcome date. */
export function updateReferral(S, refId, d) {
  const r = S.refs.get(refId) || err('Referral not found.');
  if (!isLive(r)) err('This referral is voided.');
  if (!d.Direction || !String(d.Organization || '').trim()) err('Direction and organization are required.');
  checkList(S, 'RefDirection', d.Direction, 'Direction'); checkList(S, 'RefOutcome', d.Outcome || 'Pending', 'Outcome', r.Outcome); checkList(S, 'YesNo', d.InSurveyCTO);
  const date = ymd(d.RefDate || r.RefDate);
  if (!isYmd(date)) err('Referral date is not valid.');
  const out = d.Outcome || 'Pending';
  checkList(S, 'Branch', d.Branch, '', branchOf(S, 'refs', r));
  const nr = Object.assign({}, r, { Branch: d.Branch || branchOf(S, 'refs', r), RefDate: date, Direction: d.Direction, Organization: String(d.Organization).trim(), FocalPoint: d.FocalPoint || '',
    Reason: d.Reason || '', Outcome: out, OutcomeDate: out === 'Pending' ? '' : ymd(d.OutcomeDate || r.OutcomeDate || today()), InSurveyCTO: d.InSurveyCTO || '', Notes: d.Notes || '', UpdatedAt: nowIso() });
  return { writes: [[COLL.refs, refId, nr]], result: diff(r, nr) };
}
/** All referrals with the person's name and branch, newest first. */
export function referralList(S, f) {
  f = f || {};
  const t = today();
  return rows(S, 'refs').filter(isLive).map(r => {
    const b = S.bens.get(r.NationalID) || {};
    return Object.assign({}, r, { FullName: b.FullName || r.NationalID, Phone: b.Phone || '', Branch: branchOf(S, 'refs', r), DaysWaiting: r.Outcome === 'Pending' ? daysBetween(r.RefDate, t) : '' });
  }).filter(r => (!f.month || String(r.RefDate).startsWith(f.month)) && (!f.branch || r.Branch === f.branch) && (!f.org || r.Organization === f.org) &&
    (!f.outcome || r.Outcome === f.outcome) && (!f.direction || r.Direction === f.direction))
    .sort((a, b) => String(b.RefDate).localeCompare(String(a.RefDate)) || String(b.CreatedAt).localeCompare(String(a.CreatedAt)));
}
/** All device work rows with the person's name. Counts: donations = one per person per date; prostheses = one per limb row. */
export function workList(S, f) {
  f = f || {};
  return rows(S, 'work').filter(isLive).map(w => Object.assign({}, w, { FullName: (S.bens.get(w.NationalID) || {}).FullName || w.NationalID }))
    .filter(w => (!f.month || String(w.WorkDate).startsWith(f.month)) && (!f.from || w.WorkDate >= f.from) && (!f.to || w.WorkDate <= f.to) &&
      (!f.branch || w.Branch === f.branch) && (!f.type || w.WorkType === f.type) && (!f.donor || w.Donor === f.donor) &&
      (!f.limb || (f.limb === 'Leg' ? w.Limb && !isArm(w.Limb) : f.limb === 'Arm' ? isArm(w.Limb) : w.Limb === f.limb)) && (!f.by || w.DoneBy === f.by))
    .sort((a, b) => String(b.WorkDate).localeCompare(String(a.WorkDate)) || String(b.CreatedAt).localeCompare(String(a.CreatedAt)));
}
export const donations = list => new Set(list.map(w => w.NationalID + '|' + w.WorkDate)).size;
export const prostheses = list => list.reduce((n, w) => n + (w.Limb ? 1 : (Number(w.Quantity) || 1)), 0);

export function pendingReferrals(S) {
  const t = today();
  return rows(S, 'refs').filter(r => isLive(r) && r.Outcome === 'Pending')
    .map(r => Object.assign({}, r, { FullName: (S.bens.get(r.NationalID) || {}).FullName || '', Phone: (S.bens.get(r.NationalID) || {}).Phone || '', DaysWaiting: daysBetween(r.RefDate, t) }))
    .sort((a, b) => b.DaysWaiting - a.DaysWaiting);
}
export function addClosure(S, c) {
  const b = requireBen(S, c.NationalID);
  if (!c.Reason) err('Choose the discharge reason.');
  checkList(S, 'ClosureReason', c.Reason, 'Reason');
  const date = pastDate(c.ClosureDate || today(), 'Discharge');
  const id = newId('C', date, x => S.closures.has(x));
  const branch = c.Branch || b.Branch || ''; checkList(S, 'Branch', branch, '', b.Branch);
  return { writes: [[COLL.closures, id, { ClosureID: id, NationalID: b.NationalID, ClosureDate: date, Branch: branch, Reason: c.Reason, Notes: c.Notes || '', Status: 'OK', CreatedAt: nowIso() }]], result: id };
}
export function addDocument(S, d) {
  const b = requireBen(S, d.NationalID);
  if (!d.DocType) err('Choose the document type.');
  checkList(S, 'DocType', d.DocType, 'Document type');
  if (!String(d.FileURL || '').trim()) err('Paste the link to the file (for example the Google Drive link).');
  const date = pastDate(d.DocDate || today(), 'Document');
  const id = newId('D', date, x => S.docs.has(x));
  return { writes: [[COLL.docs, id, { DocID: id, NationalID: b.NationalID, DocDate: date, DocType: d.DocType, FileName: d.FileName || '', FileURL: String(d.FileURL).trim(), Notes: d.Notes || '', Status: 'OK', CreatedAt: nowIso() }]], result: id };
}

/** Void (never delete). Voiding a visit voids its assessment and device work too. */
export function voidRow(S, k, rowId, reason) {
  const ev = EVENTS[k] || err('This row cannot be voided.');
  if (!String(reason || '').trim()) err('Give a reason for voiding.');
  const r = S[k].get(rowId) || err(rowId + ' not found.');
  if (!isLive(r)) err('Already voided.');
  const v = x => Object.assign({}, x, { Status: 'Voided', Notes: [x.Notes, 'Voided: ' + reason].filter(Boolean).join(' | ') });
  const writes = [[COLL[k], rowId, v(r)]];
  if (k === 'visits') {
    rows(S, 'assess').filter(a => a.VisitID === rowId && isLive(a)).forEach(a => writes.push([COLL.assess, a.AssessID, v(a)]));
    rows(S, 'work').filter(w => w.LinkedVisitID === rowId && isLive(w)).forEach(w => writes.push([COLL.work, w.WorkID, v(w)]));
    rows(S, 'appts').filter(a => a.LinkedVisitID === rowId && a.Status === 'Attended')
      .forEach(a => writes.push([COLL.appts, a.ApptID, Object.assign({}, a, { Status: a.ApptDate < today() ? 'No-show' : 'Scheduled', LinkedVisitID: '' })]));
  }
  if (k === 'assess') { // untick Assessment on its visit, so session totals are right and it can be ticked again
    const vis = S.visits.get(r.VisitID);
    if (isLive(vis) && asList(vis.SessionTypes).includes('Assessment') && !rows(S, 'assess').some(a => a.AssessID !== rowId && isLive(a) && a.VisitID === r.VisitID)) {
      const types = asList(vis.SessionTypes).filter(t => t !== 'Assessment');
      const hadWork = rows(S, 'work').some(w => isLive(w) && w.LinkedVisitID === r.VisitID);
      writes.push([COLL.visits, vis.VisitID, Object.assign({}, vis, { SessionTypes: types.join(', '), Department: department(S, types) || (hadWork ? 'P&O' : '') })]);
    }
  }
  if (k === 'appts') writes[0][2].Status = 'Voided';
  return { writes, result: true, label: ev.label };
}

/** Undo a void. A visit comes back with the assessment and device work that were voided with it, and its appointment is Attended again. */
export function restoreRow(S, k, rowId) {
  const ev = EVENTS[k] || err('This row cannot be restored.');
  const r = S[k].get(rowId) || err(rowId + ' not found.');
  if (isLive(r)) err('This is not voided.');
  const MARK = 'Voided: ', at = x => { const n = String(x.Notes || ''), i = n.lastIndexOf(MARK); return i === 0 || n.slice(i - 3, i) === ' | ' ? i : -1; };
  const reason = x => at(x) < 0 ? '' : x.Notes.slice(at(x));
  const back = x => Object.assign({}, x, { Status: 'OK', Notes: at(x) < 0 ? x.Notes || '' : x.Notes.slice(0, Math.max(0, at(x) - 3)), UpdatedAt: nowIso() });
  const row = back(r), writes = [[COLL[k], rowId, row]];
  if (k === 'visits') {
    if (rows(S, 'visits').some(v => isLive(v) && v.NationalID === r.NationalID && v.VisitDate === r.VisitDate)) err('There is already another visit on ' + r.VisitDate + '. One person has one visit per day: add what is missing to that visit.');
    const same = x => x.Status === 'Voided' && reason(x) === reason(r);
    rows(S, 'assess').filter(a => a.VisitID === rowId && same(a)).slice(0, 1).forEach(a => writes.push([COLL.assess, a.AssessID, back(a)]));
    rows(S, 'work').filter(w => w.LinkedVisitID === rowId && same(w)).forEach(w => writes.push([COLL.work, w.WorkID, back(w)]));
    const ap = S.appts.get(r.LinkedApptID);
    if (ap && ap.ApptDate === r.VisitDate && ['Scheduled', 'No-show'].includes(ap.Status)) writes.push(attended(ap, rowId, r.Branch));
    else if (r.LinkedApptID && !(ap && ap.LinkedVisitID === rowId)) row.LinkedApptID = '';
  }
  if (k === 'assess' || k === 'work') {
    const vis = S.visits.get(k === 'assess' ? r.VisitID : r.LinkedVisitID);
    if (vis && !isLive(vis)) err('Its visit on ' + vis.VisitDate + ' is voided too. Undo the void of the visit first.');
    if (k === 'assess' && rows(S, 'assess').some(a => isLive(a) && a.VisitID === r.VisitID)) err('This visit already has another assessment. Use Edit on that one.');
    if (vis) {
      const types = uniq(asList(vis.SessionTypes).concat(k === 'assess' ? ['Assessment'] : []));
      const nv = Object.assign({}, vis, { SessionTypes: types.join(', '), Department: department(S, types) || 'P&O' });
      if (!sameValue(nv.SessionTypes, vis.SessionTypes) || !sameValue(nv.Department, vis.Department)) writes.push([COLL.visits, vis.VisitID, nv]);
    }
  }
  return { writes, result: ev.label };
}

/** Correct National ID (old → new): moves the person and every row to the new ID. The old record is kept as "Moved". */
export function correctId(S, oldId, newIdRaw) {
  const b = requireBen(S, oldId);
  const nid = normId(newIdRaw);
  if (!validId(nid)) err('New National ID ' + nid + ' is not correct (check digit).');
  if (nid === b.NationalID) err('The new ID is the same as the old one.');
  if (findBen(S, nid)) err('ID ' + nid + ' is already registered (' + findBen(S, nid).FullName + ').');
  const now = nowIso();
  const writes = [[COLL.bens, nid, Object.assign({}, b, { NationalID: nid, UpdatedAt: now, Notes: [b.Notes, 'ID corrected from ' + b.NationalID].filter(Boolean).join(' | ') })],
    [COLL.bens, b.NationalID, Object.assign({}, b, { Status: 'Moved', MovedTo: nid, UpdatedAt: now })]];
  Object.keys(EVENTS).forEach(k => rows(S, k).filter(r => r.NationalID === b.NationalID)
    .forEach(r => writes.push([COLL[k], r[EVENTS[k].id], Object.assign({}, r, { NationalID: nid })])));
  return { writes, result: nid };
}

/* ───────────── Screens ───────────── */
export function benView(S, id) {
  const b = requireBen(S, id);
  const mine = k => rows(S, k).filter(r => r.NationalID === b.NationalID).sort((x, y) => String(y[EVENTS[k].date]).localeCompare(String(x[EVENTS[k].date])) || String(y.CreatedAt).localeCompare(String(x.CreatedAt)));
  const assessments = mine('assess');
  assessments.filter(isLive).slice().reverse().forEach((a, i) => { a.AssessNo = i + 1; });
  const visits = mine('visits'), work = mine('work');
  const lastPhase = visits.map(r => [r.VisitDate, r]).concat(work.map(r => [r.WorkDate, r])).filter(p => isLive(p[1]) && p[1].Phase)
    .sort((x, y) => y[0].localeCompare(x[0])).map(p => p[1].Phase)[0] || '';
  const ageNow = ageAt(b, today());
  return {
    ben: Object.assign({}, b, { missing: missingFields(b), AgeNow: ageNow, AgeGroupNow: ageGroup(S, ageNow), lastPhase }),
    limbs: limbsOn(S, b, today()),
    status: statusOne(S, b.NationalID),
    visits, assessments, deviceWork: work, appointments: mine('appts'), referrals: mine('refs'), closures: mine('closures'), documents: mine('docs')
  };
}

export function todayView(S, branch) {
  const t = today();
  const br = r => !branch || r.Branch === branch;
  const nm = id => (S.bens.get(id) || {}).FullName || '(not registered)';
  const ph = id => (S.bens.get(id) || {}).Phone || '';
  const expected = rows(S, 'appts').filter(r => r.Status === 'Scheduled' && r.ApptDate === t && br(r))
    .sort((a, b) => String(a.ApptSlot).localeCompare(String(b.ApptSlot)))
    .map(r => Object.assign({}, r, { FullName: nm(r.NationalID), Phone: ph(r.NationalID) }));
  const worked = {};
  rows(S, 'work').forEach(w => { if (w.LinkedVisitID && isLive(w)) worked[w.LinkedVisitID] = [worked[w.LinkedVisitID], w.WorkType].filter(Boolean).join(', '); });
  const vt = rows(S, 'visits').filter(r => isLive(r) && r.VisitDate === t && br(r)).sort((a, b) => String(a.CreatedAt).localeCompare(String(b.CreatedAt)));
  const map = r => Object.assign({}, r, { FullName: nm(r.NationalID), Arrived: hhmm(r.CreatedAt), Booked: r.LinkedApptID ? 'Booked' : 'Walk-in',
    Did: [r.SessionTypes, worked[r.VisitID]].filter(Boolean).join(', ') });
  const done = r => asList(r.SessionTypes).length || worked[r.VisitID];
  const incomplete = rows(S, 'bens').filter(b => b.Status !== 'Moved' && br(b) && missingFields(b).length)
    .map(b => ({ NationalID: b.NationalID, FullName: b.FullName, RegDate: b.RegDate, missing: missingFields(b), temp: isTempId(b.NationalID) }))
    .sort((a, b) => String(b.RegDate).localeCompare(String(a.RegDate)));
  return { today: t, expected, queue: vt.filter(r => !done(r)).map(map), done: vt.filter(done).map(map), incomplete };
}

/** Cases: a discharge ends a case; anything after it (repair, maintenance, new prosthesis…) starts the next case. */
export function casesOf(S, id) {
  const ds = rows(S, 'closures').filter(c => isLive(c) && c.NationalID === id).map(c => c.ClosureDate).sort();
  const evs = [];
  [['visits', 'VisitDate'], ['work', 'WorkDate'], ['assess', 'AssessDate']].forEach(([k, d]) => rows(S, k).forEach(r => { if (isLive(r) && r.NationalID === id && r[d]) evs.push(r[d]); }));
  evs.sort();
  const out = [];
  evs.forEach(d => {
    const n = ds.filter(x => x < d).length; // a visit on the discharge day belongs to the case it ends
    if (!out[n]) out[n] = { no: n + 1, from: d, to: ds[n] || '' };
  });
  ds.forEach((d, i) => { if (!out[i]) out[i] = { no: i + 1, from: '', to: d }; });
  return out.filter(Boolean);
}
export const caseNoOn = (S, id, day) => rows(S, 'closures').filter(c => isLive(c) && c.NationalID === id && c.ClosureDate < day).length + 1;

/* ───────────── Status (calculated) ───────────── */
const POST_TYPES = ['Post-prosthetic training', 'Gait training'];
const FIT_TYPES = ['Casting / Measurement', 'Fitting', 'Adjustment'];
const ACTION_STATUS = { 'Start casting': 'Casting–Fitting', 'Waiting list': 'Waiting', 'Pre-prosthetic training first': 'In pre-prosthetic training',
  'Repair': 'Repair', 'Refer out': 'Referred out', 'Out of criteria': 'Out of criteria', 'Other': 'Assessed' };
const NOT_ACTIVE = ['Discharged', 'Out of criteria', 'Referred out'];

function loadEvents(S, onlyId) {
  const g = {};
  const add = (k, kind, dcol) => rows(S, k).forEach(r => {
    if (!isLive(r) || !r[dcol] || (onlyId && r.NationalID !== onlyId)) return;
    (g[r.NationalID] = g[r.NationalID] || []).push({ kind, date: r[dcol], row: r });
  });
  add('visits', 'visit', 'VisitDate'); add('assess', 'assess', 'AssessDate'); add('work', 'work', 'WorkDate'); add('closures', 'closure', 'ClosureDate');
  return g;
}
function stageFromDay(evs) {
  const types = [];
  evs.filter(e => e.kind === 'visit').forEach(e => asList(e.row.SessionTypes).forEach(t => types.push(t)));
  const works = evs.filter(e => e.kind === 'work').map(e => e.row.WorkType);
  const assess = evs.filter(e => e.kind === 'assess').sort((a, b) => String(b.row.CreatedAt).localeCompare(String(a.row.CreatedAt)))[0];
  if (types.some(t => POST_TYPES.includes(t))) return 'In post-prosthetic training';
  if (works.some(isNewProsthesis)) return 'Delivered';
  if (types.some(t => FIT_TYPES.includes(t))) return 'Casting–Fitting';
  if (types.includes('Pre-prosthetic training')) return 'In pre-prosthetic training';
  if (assess) return ACTION_STATUS[assess.row.Action] || 'Assessed';
  if (works.some(w => isRepairType(w) || isMaintType(w))) return 'Repair';
  if (works.length) return 'Device work';
  return '';
}
function statusFor(ben, evs, t, flagDays) {
  evs = (evs || []).slice().sort((a, b) => a.date.localeCompare(b.date));
  const closures = evs.filter(e => e.kind === 'closure'), others = evs.filter(e => e.kind !== 'closure');
  const lastOther = others.length ? others[others.length - 1].date : '';
  const lastClosure = closures.length ? closures[closures.length - 1].date : '';
  let stage = '';
  if (lastClosure && lastClosure >= lastOther) stage = 'Discharged';
  else {
    const days = uniq(others.map(e => e.date)).sort().reverse();
    for (let i = 0; i < days.length && !stage; i++) stage = stageFromDay(others.filter(e => e.date === days[i]));
    if (!stage) stage = others.length ? 'Seen' : 'Registered';
  }
  const attend = others.filter(e => e.kind === 'visit' || e.kind === 'work').map(e => e.date);
  const lastVisit = attend.length ? attend[attend.length - 1] : '';
  const since = lastVisit ? daysBetween(lastVisit, t) : (ben.RegDate ? daysBetween(ben.RegDate, t) : '');
  const active = !NOT_ACTIVE.includes(stage);
  // imported from the old sheets and not seen since the import: no "over 30 days" flag (old finished cases have no discharge)
  const quietImport = !!ben.Imported && (!lastVisit || lastVisit < String(ben.CreatedAt || '').slice(0, 10));
  const assess = evs.filter(e => e.kind === 'assess');
  const lastA = assess.length ? assess[assess.length - 1].row : null;
  return {
    NationalID: ben.NationalID, FullName: ben.FullName, Branch: ben.Branch, CurrentStatus: stage, Active: active ? 'Yes' : 'No',
    LastEventDate: evs.length ? evs[evs.length - 1].date : '', LastVisitDate: lastVisit, DaysSinceLastVisit: since,
    Flag: active && !quietImport && since !== '' && since > flagDays ? 'Over ' + flagDays + ' days' : '',
    LatestAction: lastA ? lastA.Action : '', LatestDiagnosis: (assess.slice().reverse().find(e => e.row.Diagnosis) || { row: {} }).row.Diagnosis || '',
    CaseNo: Math.max(1, stage === 'Discharged' ? closures.length : closures.filter(c => c.date < (lastOther || '')).length + 1),
    AssessmentCount: assess.length
  };
}
const withLimbs = (S, b, r) => Object.assign(r, { Limbs: limbText(limbsOn(S, b, today()).map(l => Object.assign({}, l, { Level: l.LevelNow }))) });
export function statusOne(S, id) { const b = requireBen(S, id); return withLimbs(S, b, statusFor(b, loadEvents(S, b.NationalID)[b.NationalID], today(), Number(setting(S, 'FlagDays')))); }
export function statusAll(S) {
  const g = loadEvents(S), t = today(), flag = Number(setting(S, 'FlagDays'));
  return rows(S, 'bens').filter(b => b.Status !== 'Moved').map(b => withLimbs(S, b, statusFor(b, g[b.NationalID], t, flag)));
}
export function statusSummary(S) {
  const list = statusAll(S);
  const counts = {};
  list.forEach(r => { counts[r.CurrentStatus] = (counts[r.CurrentStatus] || 0) + 1; });
  return { rows: list, counts, flagged: list.filter(r => r.Flag).length, active: list.filter(r => r.Active === 'Yes').length, total: list.length };
}

/* ───────────── Reports ───────────── */
/** The values to count: sessions and components hold several ("a, b"); any other field is one value, also when it has a comma in it. */
function valuesOf(row, key, none) {
  const v = typeof key === 'function' ? key(row) : row[key];
  return key === 'SessionTypes' || key === 'Components' ? asList(v || none) : [String(v || none)];
}
export function report(S, f) {
  f = f || {};
  const from = ymd(f.from), to = ymd(f.to);
  if (!isYmd(from) || !isYmd(to)) err('Choose From and To dates.');
  if (from > to) err('From is after To.');
  const inR = d => d >= from && d <= to;
  const match = r => (!f.branch || r.Branch === f.branch) && (!f.phase || r.Phase === f.phase) && (!f.donor || r.Donor === f.donor) &&
    (!f.gender || r.Gender === f.gender) && (!f.ageGroup || r.AgeGroup === f.ageGroup);
  // rows without their own branch, gender and age: the person's branch (as in the Records tab and the Dashboard), their age on that day
  // referrals, discharges and assessments: the branch where they happened (see branchOf); gender and age of the person on that day
  const matchAt = (k, r, day) => (!f.branch || branchOf(S, k, r) === f.branch) && matchGA(S.bens.get(r.NationalID) || {}, day);
  const matchGA = (b, day) => { if (!f.gender && !f.ageGroup) return true; const d = demo(S, b, day); return (!f.gender || d.Gender === f.gender) && (!f.ageGroup || d.AgeGroup === f.ageGroup); };
  const noPD = f.phase || f.donor ? 'The prosthesis type and donor filters do not apply here.' : '';
  const ga = r => (r.Gender || 'Gender unknown') + ' · ' + (r.AgeGroup || 'age unknown');
  const count = (arr, key) => {
    const o = {};
    arr.forEach(x => valuesOf(x, key, '(blank)').forEach(v => { o[v] = (o[v] || 0) + 1; }));
    return Object.keys(o).sort((a, b) => o[b] - o[a]).map(k => [k, o[k]]);
  };
  const out = [];
  const sec = (title, r, note) => out.push({ title, rows: r, note: note || '' });

  const bens = rows(S, 'bens').filter(b => b.Status !== 'Moved');
  const visitsAll = rows(S, 'visits').filter(isLive), assessAll = rows(S, 'assess').filter(isLive), workAll = rows(S, 'work').filter(isLive);
  const visits = visitsAll.filter(r => inR(r.VisitDate) && match(r));
  const work = workAll.filter(r => inR(r.WorkDate) && match(r));
  const newB = bens.filter(b => inR(b.RegDate) && (!f.branch || branchOf(S, 'bens', b) === f.branch) && (!f.gender || b.Gender === f.gender) && (!f.ageGroup || b.AgeGroupAtReg === f.ageGroup));
  const served = new Set(visits.concat(work).map(r => r.NationalID));
  const booked = visits.filter(v => v.LinkedApptID).length;
  sec('People', [['New beneficiaries registered', newB.length], ['People served (visit or device work)', served.size]]);
  sec('Visits', [['Visits (one per person per day)', visits.length], ['Booked', booked], ['Walk-in', visits.length - booked],
    ['Arrived but nothing ticked', visits.filter(v => !asList(v.SessionTypes).length && !workAll.some(w => w.LinkedVisitID === v.VisitID)).length]]);
  const first = {};
  visits.map(v => [v.VisitDate, v]).concat(work.map(w => [w.WorkDate, w])).sort((a, b) => a[0].localeCompare(b[0]))
    .forEach(p => { if (!first[p[1].NationalID]) first[p[1].NationalID] = p[1]; });
  sec('People served by gender and age', count(Object.values(first), ga), 'Each person once, with the age group on their first service in the period. Child = under ' + setting(S, 'ChildAgeUnder') + ' on that day.');
  sec('Visits by gender and age', count(visits, ga));
  sec('Device work by gender and age', count(work, ga));
  sec('New beneficiaries by gender and age', count(newB, b => (b.Gender || 'Gender unknown') + ' · ' + (b.AgeGroupAtReg || 'age unknown')));
  sec('New beneficiaries by limbs', count(newB, b => limbGroup(limbsOf(b))), 'Both legs / both arms = bilateral.');
  sec('Limbs of new beneficiaries by level', count(newB.flatMap(limbsOf), l => (isArm(l.Limb) ? 'Arm' : 'Leg') + ' · ' + (l.Level || 'level not set')));
  sec('Limbs of new beneficiaries by cause of injury', count(newB.flatMap(limbsOf), l => l.Cause || 'cause not set'));
  sec('Visits by department', count(visits.filter(v => v.Department), 'Department'));
  sec('Sessions by type', count(visits.filter(v => v.SessionTypes), 'SessionTypes'), 'A visit with two session types counts once in each.');
  sec('MHPSS sessions by format', count(visits.filter(v => v.MHPSSFormat), 'MHPSSFormat'));

  const nth = {};
  const sortedA = assessAll.slice().sort((a, b) => a.AssessDate.localeCompare(b.AssessDate) || String(a.CreatedAt).localeCompare(String(b.CreatedAt)));
  const no = new Map();
  sortedA.forEach(a => { nth[a.NationalID] = (nth[a.NationalID] || 0) + 1; no.set(a.AssessID, nth[a.NationalID]); });
  const assess = assessAll.filter(a => inR(a.AssessDate) && (!f.phase || a.Phase === f.phase) && (!f.donor || a.Donor === f.donor) && matchAt('assess', a, a.AssessDate));
  sec('Assessments by number', count(assess, a => no.get(a.AssessID) >= 3 ? '#3 or later' : '#' + no.get(a.AssessID)));
  sec('Assessments by action', count(assess, 'Action'));
  sec('Surgery since last assessment', [['Yes', assess.filter(a => a.SurgerySinceLast === 'Yes').length]].concat(count(assess.filter(a => a.SurgeryType), 'SurgeryType')));

  const firstNew = {};
  workAll.filter(w => isNewProsthesis(w.WorkType) && (w.DeviceSource || 'HI') === 'HI')
    .forEach(w => { if (!firstNew[w.NationalID] || w.WorkDate < firstNew[w.NationalID].WorkDate) firstNew[w.NationalID] = w; });
  const fu = visits.filter(v => firstNew[v.NationalID] && v.VisitDate > firstNew[v.NationalID].WorkDate).length;
  const waits = [];
  Object.keys(firstNew).forEach(id => {
    const day = firstNew[id].WorkDate;
    if (!inR(day) || !match(firstNew[id])) return;
    const before = assessAll.filter(a => a.NationalID === id && a.AssessDate <= day).map(a => a.AssessDate).sort();
    if (before.length) waits.push(daysBetween(before[before.length - 1], day));
  });
  sec('Follow-up & waiting', [['Follow-up visits (after first HI prosthesis)', fu], ['First prostheses delivered in period (with an assessment before)', waits.length],
    ['Average waiting days (latest assessment → delivery)', waits.length ? Math.round(waits.reduce((a, b) => a + b, 0) / waits.length) : ''],
    ['Longest wait (days)', waits.length ? Math.max(...waits) : '']]);

  // prostheses and people are different numbers: a person with both legs can get two prostheses
  const newP = work.filter(w => isNewProsthesis(w.WorkType));
  const ppl = a => new Set(a.map(w => w.NationalID)).size;
  const twoP = Object.values(newP.reduce((o, w) => { o[w.NationalID] = (o[w.NationalID] || 0) + 1; return o; }, {})).filter(n => n > 1).length;
  sec('Prostheses and people', [['New prostheses (one per limb)', newP.length], ['People who received a new prosthesis', ppl(newP)],
    ['People who received more than one', twoP]].concat((L(S).Phase || []).map(ph => {
      const a = newP.filter(w => w.Phase === ph); return [ph + ' prostheses', a.length + ' prostheses · ' + ppl(a) + ' people'];
    })), 'One device row = one prosthesis for one limb.');
  sec('New prostheses by limb and level', count(newP, w => w.Limb ? (isArm(w.Limb) ? 'Arm' : 'Leg') + ' · ' + (w.LimbLevel || 'level not recorded') : 'Limb not recorded'));
  const types = uniq((L(S).WorkType || []).concat(work.map(w => w.WorkType)));
  sec('Device work: donations and prostheses', [['All device work', donations(work) + ' donations · ' + prostheses(work) + ' prostheses']]
    .concat(types.map(t => { const a = work.filter(w => w.WorkType === t); return a.length ? [t, donations(a) + ' donations · ' + prostheses(a) + ' prostheses'] : null; }).filter(Boolean)),
    'Donation = one person on one date (a bilateral fitting is 1 donation). Prosthesis = one per limb (a bilateral fitting is 2 prostheses).');
  sec('Device work by type', count(work, 'WorkType'));
  sec('Device work by technician', count(work, w => w.DoneBy || '(not recorded)'));
  sec('People served by device work type', Object.entries(work.reduce((o, w) => { (o[w.WorkType] = o[w.WorkType] || new Set()).add(w.NationalID); return o; }, {}))
    .map(([k, v]) => [k, v.size]).sort((a, b) => b[1] - a[1]), 'Each person once per work type.');
  sec('Device work by prosthesis type', count(work, w => w.Phase || '(not set)'));
  sec('Device work by source', count(work, w => w.DeviceSource || 'HI'));
  sec('Components used', count(work.filter(w => w.Components), 'Components'));
  sec('Certificates', [['Archived', work.filter(w => w.CertificateArchived === true).length], ['Not archived', work.filter(w => w.CertificateArchived !== true).length]]);

  const appts = rows(S, 'appts').filter(a => a.Status !== 'Voided' && inR(a.ApptDate) && (!f.branch || a.Branch === f.branch) && (!f.phase || a.Phase === f.phase) && matchGA(S.bens.get(a.NationalID) || {}, a.ApptDate));
  const att = appts.filter(a => a.Status === 'Attended').length, ns = appts.filter(a => a.Status === 'No-show').length;
  sec('Appointments', [['Attended', att], ['No-show', ns], ['Cancelled', appts.filter(a => a.Status === 'Cancelled').length],
    ['No-show rate', att + ns ? Math.round(ns / (att + ns) * 100) + '%' : ''], ['Walk-in visits (not in the rate)', visits.length - booked]], f.donor ? 'The donor filter does not apply to appointments.' : '');

  const refs = rows(S, 'refs').filter(r => isLive(r) && inR(r.RefDate) && matchAt('refs', r, r.RefDate));
  sec('Referrals made', count(refs, 'Direction'), noPD);
  sec('Referral outcomes', count(refs, 'Outcome'), noPD);
  sec('Discharges by reason', count(rows(S, 'closures').filter(c => isLive(c) && inR(c.ClosureDate) && matchAt('closures', c, c.ClosureDate)), 'Reason'), noPD);
  const o = {};
  visits.forEach(v => { const k = v.Donor || '(blank)'; o[k] = o[k] || [0, 0]; o[k][0]++; });
  work.forEach(w => { const k = w.Donor || '(blank)'; o[k] = o[k] || [0, 0]; o[k][1]++; });
  sec('By donor', Object.keys(o).map(k => [k, o[k][0] + ' visits · ' + o[k][1] + ' device jobs']));
  const st = statusSummary(S);
  sec('Current status (today, all branches)', Object.entries(st.counts).concat([['Active', st.active], ['Flagged: no visit for more than ' + setting(S, 'FlagDays') + ' days', st.flagged]]));
  return { from, to, filters: f, sections: out };
}

/* ───────────── Export tables (for Excel / Google Sheets) ───────────── */
export const EXPORT_COLUMNS = {
  bens: BEN_FIELDS.filter(f => f !== 'Limbs').concat(['RegBranch', 'CurrentStatus', 'CaseNo', 'LatestDiagnosis', 'EverAssessed']),
  limbs: ['NationalID', 'FullName'].concat(LIMB_FIELDS, ['LevelNow', 'LevelChangedOn']),
  visits: ['VisitID', 'NationalID', 'VisitDate', 'CaseNo', 'Branch', 'Center', 'Phase', 'Donor', 'SessionTypes', 'StaffInvolved', 'StaffNames', 'MHPSSFormat', 'Department', 'VisitOutcome', 'Gender', 'AgeAtEvent', 'AgeGroup', 'LinkedApptID', 'Notes', 'Status', 'CreatedAt'],
  assess: ['AssessID', 'VisitID', 'NationalID', 'AssessDate', 'Branch', 'Phase', 'Donor', 'AssessedBy', 'Physio', 'Diagnosis', 'AssessOutcome', 'Action', 'SurgerySinceLast', 'SurgeryDate', 'SurgeryType', 'SurgeryLimbs', 'CurrentAmputationLevel', 'Notes', 'Status', 'CreatedAt'],
  appts: ['ApptID', 'NationalID', 'ApptDate', 'ApptSlot', 'Branch', 'Purpose', 'Phase', 'Status', 'CalledAt', 'CalledBy', 'LinkedVisitID', 'Notes', 'CreatedAt'],
  work: ['WorkID', 'NationalID', 'WorkDate', 'CaseNo', 'Branch', 'Center', 'Phase', 'Donor', 'WorkType', 'DoneBy', 'Received', 'Limb', 'LimbLevel', 'DeviceSource', 'Components', 'Quantity', 'Item', 'CertificateArchived', 'Gender', 'AgeAtEvent', 'AgeGroup', 'LinkedVisitID', 'Notes', 'Status', 'CreatedAt'],
  refs: ['RefID', 'NationalID', 'RefDate', 'Branch', 'Direction', 'Organization', 'FocalPoint', 'Reason', 'Outcome', 'OutcomeDate', 'InSurveyCTO', 'Notes', 'LinkedVisitID', 'Status', 'CreatedAt'],
  closures: ['ClosureID', 'NationalID', 'ClosureDate', 'Branch', 'Reason', 'Notes', 'Status', 'CreatedAt'],
  docs: ['DocID', 'NationalID', 'DocDate', 'DocType', 'FileName', 'FileURL', 'Notes', 'Status', 'CreatedAt']
};
export const EXPORT_NAMES = { bens: 'Beneficiaries', limbs: 'Limbs', visits: 'Visits', assess: 'Assessments', appts: 'Appointments', work: 'Device work', refs: 'Referrals', closures: 'Discharges', docs: 'Documents' };

/** Rows for one export sheet. Limbs: one row per limb, with the level now. */
export function exportRows(S, k) {
  const bens = rows(S, 'bens').filter(b => b.Status !== 'Moved');
  if (k === 'limbs') return bens.flatMap(b => limbsOn(S, b, today()).map(l => Object.assign({ NationalID: b.NationalID, FullName: b.FullName }, l)));
  if (k === 'bens') {
    const st = new Map(statusAll(S).map(r => [r.NationalID, r]));
    const seen = new Set(rows(S, 'assess').filter(isLive).map(a => a.NationalID));
    return rows(S, 'bens').map(b => { const s = st.get(b.NationalID) || {}; return Object.assign({}, b, { RegBranch: branchOf(S, 'bens', b), LimbSummary: limbText(limbsOf(b)), CurrentStatus: s.CurrentStatus || '', CaseNo: s.CaseNo || '', LatestDiagnosis: s.LatestDiagnosis || '', EverAssessed: seen.has(b.NationalID) ? 'Yes' : 'No' }); });
  }
  if (k === 'visits' || k === 'work') {
    const d = EVENTS[k].date;
    return rows(S, k).map(r => Object.assign({}, r, { CaseNo: caseNoOn(S, r.NationalID, r[d]) }));
  }
  if (k === 'assess' || k === 'refs' || k === 'closures') return rows(S, k).map(r => Object.assign({}, r, { Branch: branchOf(S, k, r) }));
  return rows(S, k);
}

/* ───────────── Dashboard (totals only: no names, IDs or phones) ───────────── */
export function dashboard(S, f) {
  f = f || {};
  const from = ymd(f.from), to = ymd(f.to);
  if (!isYmd(from) || !isYmd(to)) err('Choose From and To dates.');
  const inR = d => d >= from && d <= to;
  const br = r => !f.branch || r.Branch === f.branch;
  const at = k => r => !f.branch || branchOf(S, k, r) === f.branch; // counted where it happened
  const tally = (arr, key) => { const o = {}; arr.forEach(x => valuesOf(x, key, '(not recorded)').forEach(v => { o[v] = (o[v] || 0) + 1; })); return Object.entries(o).sort((a, b) => b[1] - a[1]); };
  const bens = rows(S, 'bens').filter(b => b.Status !== 'Moved' && at('bens')(b));
  const visitsAll = rows(S, 'visits').filter(r => isLive(r) && br(r));
  const visits = visitsAll.filter(r => inR(r.VisitDate));
  const work = rows(S, 'work').filter(r => isLive(r) && br(r) && inR(r.WorkDate));
  const assess = rows(S, 'assess').filter(a => isLive(a) && inR(a.AssessDate) && at('assess')(a));
  const refs = rows(S, 'refs').filter(r => isLive(r) && inR(r.RefDate) && at('refs')(r));
  const dis = rows(S, 'closures').filter(c => isLive(c) && inR(c.ClosureDate) && at('closures')(c));
  const newB = bens.filter(b => inR(b.RegDate));
  const first = {};
  visits.map(v => [v.VisitDate, v]).concat(work.map(w => [w.WorkDate, w])).sort((a, b) => a[0].localeCompare(b[0])).forEach(p => { if (!first[p[1].NationalID]) first[p[1].NationalID] = p[1]; });
  const served = Object.values(first);
  const months = [];
  let y = Number(to.slice(0, 4)), m = Number(to.slice(5, 7));
  for (let i = 0; i < 12; i++) { months.unshift(y + '-' + String(m).padStart(2, '0')); if (--m === 0) { m = 12; y--; } }
  const types = uniq((L(S).WorkType || []).concat(work.map(w => w.WorkType)));
  const st = statusAll(S).filter(r => br(r)); // status today: by the branch the person is with now
  return {
    from, to,
    tiles: [['New beneficiaries', newB.length], ['People served', served.length], ['Visits', visits.length], ['P&O assessments', assess.length],
      ['Donations (device)', donations(work)], ['Prostheses (per limb)', prostheses(work)], ['Referrals made', refs.length], ['Discharged', dis.length]],
    perMonth: months.map(ym => [new Date(ym + '-15T12:00:00Z').toLocaleDateString('en-GB', { month: 'short' }), visitsAll.filter(v => v.VisitDate.startsWith(ym)).length]),
    workTypes: types.map(t => { const a = work.filter(w => w.WorkType === t); return [t, donations(a), prostheses(a)]; }).filter(r => r[1] || r[2]),
    genderAge: tally(served, r => (r.Gender || 'Gender unknown') + ' · ' + (r.AgeGroup || 'age unknown')),
    causes: tally(newB.flatMap(limbsOf), l => l.Cause || 'not recorded'),
    sessions: tally(visits.filter(v => v.SessionTypes), 'SessionTypes'),
    outcomes: tally(visits.filter(v => v.VisitOutcome), 'VisitOutcome'),
    refs: tally(refs, 'Outcome'),
    status: tally(st, r => r.CurrentStatus || 'Registered')
  };
}
