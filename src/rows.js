/** How a row is kept on the server when two devices save it at the same time (offline). Used by db.js for every read and save.
 *  Two devices that open the same visit offline write the same row (see dayId), so beside the normal fields a row has:
 *   _add  values added to a list or to the notes, one entry each: both devices' entries stay
 *   _v    visits and assessments: one entry per device that opened or recorded it (an assessment: with everything it recorded)
 *   _void the entries that were known when the row was voided: a colleague's entry that was not known then keeps the row alive
 *   _set  fields changed after the row was opened: they win over the empty boxes of a second device that opens the same row later */
import { asList, department, sameValue } from './logic.js';

const token = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const filled = v => !sameValue(v, '');
/* ── Ticks and notes added on two devices at once (offline) are both kept ──
   A comma list (sessions, staff, roles) or a note that only grew is also saved as one entry per added value in _add.
   Two devices write different entries, so the server keeps both; on reading, the entries are added back to the field. */
const ADD = { visits: ['SessionTypes', 'StaffNames', 'StaffInvolved'] };
const NOTE = 'Notes', SEP = ' | ';
const key = v => encodeURIComponent(v).replace(/\./g, '%2E');
function addAdded(S, o) {
  const add = o._add; delete o._add;
  if (!add || typeof add !== 'object') return o;
  let types = false;
  Object.keys(add).forEach(f => {
    const m = add[f] || {};
    if (f === NOTE) {
      Object.keys(m).sort().forEach(k => { const part = String(m[k] || ''); if (part && !String(o.Notes || '').includes(part)) o.Notes = o.Notes ? o.Notes + SEP + part : part; });
      return;
    }
    const now = asList(o[f]), more = Object.keys(m).filter(k => m[k] === true).map(decodeURIComponent).filter(v => !now.includes(v));
    if (more.length) { o[f] = now.concat(more).join(', '); if (f === 'SessionTypes') types = true; }
  });
  if (types) o.Department = department(S, asList(o.SessionTypes)) || o.Department || '';
  return o;
}
/** The _add entries for one save: values added to a list, text added to the notes. A value taken away clears that field's entries. */
function addEntries(c, old, data, del) {
  const out = {};
  (ADD[c] || []).forEach(f => {
    const was = asList(old && old[f]), now = asList(data[f]);
    if (was.some(v => !now.includes(v))) { out[f] = del(); return; }
    const more = now.filter(v => !was.includes(v));
    if (more.length) out[f] = Object.fromEntries(more.map(v => [key(v), true]));
  });
  const was = String((old && old[NOTE]) || ''), now = String(data[NOTE] || '');
  if (now !== was && (old || c === 'visits')) {
    if (now.startsWith(was ? was + SEP : '') && now.length > was.length) out[NOTE] = { [Date.now().toString(36) + Math.random().toString(36).slice(2, 6)]: was ? now.slice(was.length + SEP.length) : now };
    else if (old) out[NOTE] = del(); // notes rewritten in an edit form: what is in the box is the note
  }
  return out;
}

/* Assessment fields that belong together: the first one decides from which device the group comes. */
const GROUPS = [['Diagnosis'], ['Action'], ['AssessOutcome'], ['AssessedBy'], ['Physio'], ['SurgerySinceLast', 'SurgeryType', 'SurgeryDate', 'SurgeryLimbs'], ['CurrentAmputationLevel', 'LimbLevels'], ['Notes'], ['Phase'], ['Donor']];
const LABEL = { AssessOutcome: 'Outcome', AssessedBy: 'Assessed by', SurgerySinceLast: 'Surgery since last', SurgeryType: 'Surgery type', CurrentAmputationLevel: 'Level' };
const ALSO = 'Also recorded on another device: ';
const known = new Map(); // table/id → the _v entries this device has seen
const MERGED = ['visits', 'assess'];

/** A row from the server (or this device's copy) → the row the app works with. */
export function readRow(S, k, id, data) {
  const o = Object.assign({}, data), vs = o._v || {}, gone = o._void, set = o._set || {};
  ['_u', '_by', '_v', '_void', '_set'].forEach(f => { delete o[f]; });
  const all = Object.keys(vs).sort(), live = all.filter(t => !(gone && gone[t]));
  if (MERGED.includes(k)) known.set(k + '/' + id, all);
  // voided by someone who did not know that a colleague was working on the same row: it stays
  const back = !!gone && live.length > 0;
  if (back && o.Status === 'Voided') o.Status = 'OK';
  const opened = all.filter(t => vs[t] && typeof vs[t] === 'object');
  if (opened.length > 1) {
    const mine = opened.filter(t => live.includes(t)), from = (mine.length ? mine : opened).map(t => vs[t]);
    if (k === 'visits') {
      ['LinkedApptID', 'Phase'].forEach(f => { if (!filled(o[f])) o[f] = (from.find(v => filled(v[f])) || {})[f] || ''; });
      o.CreatedAt = from.map(v => v.CreatedAt).filter(Boolean).sort()[0] || o.CreatedAt; // when they arrived
    } else GROUPS.forEach(g => { const v = from.filter(x => filled(x[g[0]])).pop() || {}; g.forEach(f => { o[f] = v[f] ?? ''; }); });
    Object.assign(o, set);
    if (k === 'assess' && !('Notes' in set)) {
      const also = [];
      from.forEach(v => GROUPS.flat().filter(f => f !== 'LimbLevels' && filled(v[f]) && !sameValue(v[f], o[f])).forEach(f => { const t = (LABEL[f] || f) + ': ' + v[f]; if (!also.includes(t)) also.push(t); }));
      if (also.length) o.Notes = [o.Notes, ALSO + also.join('; ')].filter(Boolean).join(SEP);
    }
  }
  addAdded(S, o);
  if (back && o.Notes) o.Notes = String(o.Notes).split(SEP).filter(x => !x.startsWith('Voided: ')).join(SEP);
  return o;
}

/** What to save beside the changed fields. old = the row before (undefined: a new row); changed = the changed fields; del = Firestore's deleteField. */
export function extras(k, id, old, data, changed, del) {
  const out = {}, add = addEntries(k, old, data, del);
  if (Object.keys(add).length) out._add = add;
  if (!MERGED.includes(k)) return out;
  const key = k + '/' + id, seen = known.get(key) || [], mine = v => { const t = token(); known.set(key, seen.concat(t)); out._v = { [t]: v }; };
  if (data.Status === 'Voided' && (!old || old.Status !== 'Voided')) { out._void = Object.fromEntries([['v', true]].concat(seen.map(t => [t, true]))); return out; }
  if (!old) mine(Object.fromEntries((k === 'visits' ? ['LinkedApptID', 'Phase', 'CreatedAt'] : GROUPS.flat()).map(f => [f, data[f] ?? ''])));
  else {
    if (k === 'visits' && ['SessionTypes', 'StaffNames', 'Department', 'VisitOutcome'].some(f => f in changed && filled(changed[f]))) mine(true); // someone recorded work on it
    const set = Object.fromEntries(Object.entries(changed).filter(([f]) => f !== 'Status' && !(k === 'visits' && (f === NOTE || ADD.visits.includes(f)))));
    if (Object.keys(set).length) out._set = set;
  }
  return out;
}
