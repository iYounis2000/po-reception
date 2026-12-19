/**
 * Firebase layer: sign-in, local copy of the data, saving.
 * Everything is kept in the browser (IndexedDB) by Firestore, so the app opens and saves with no internet.
 * Saves made offline are sent automatically when the internet comes back.
 */
import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithCredential, onAuthStateChanged, signOut, connectAuthEmulator } from 'firebase/auth';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager, CACHE_SIZE_UNLIMITED,
  collection, query, where, onSnapshot, getDocsFromCache, getDocFromCache, doc, writeBatch, serverTimestamp, Timestamp,
  connectFirestoreEmulator, setDoc, addDoc, waitForPendingWrites, disableNetwork, enableNetwork,
  terminate, clearIndexedDbPersistence, deleteField
} from 'firebase/firestore';
import { COLL, emptyStore, defaultConfig, UserError, changesOnly, asList, department } from './logic.js';

const cfg = window.PO_FIREBASE_CONFIG;
export const configured = !!(cfg && cfg.apiKey && !/PASTE/.test(cfg.apiKey));
let app, auth, fs;
export const store = emptyStore();
const listeners = new Set();
export const onChange = fn => listeners.add(fn);
let changeTimer = null;
function changed() { clearTimeout(changeTimer); changeTimer = setTimeout(() => listeners.forEach(fn => fn()), 60); }

export const sync = { pending: 0, error: '', loaded: false, fromServer: false };
/* What is up to date with the server right now. "Online" is not enough: each table arrives on its own, and a slow one may still be old. */
const fresh = new Set();
export const isFresh = (...names) => names.every(n => fresh.has(n));
function setFresh(name, yes) {
  if (yes === fresh.has(name)) return;
  if (yes) fresh.add(name); else fresh.delete(name);
  if (yes) changed();
}
let cfgKnown = false; // settings came from this device's copy or from the server (not the built-in defaults)
let accessOk; // resolves at the first answer from the server: this user may read the data
export const access = new Promise(r => { accessOk = r; });
const syncListeners = new Set();
export const onSync = fn => syncListeners.add(fn);
const syncChanged = () => syncListeners.forEach(fn => fn(sync));

export function init() {
  if (!configured) return false;
  app = initializeApp(cfg);
  auth = getAuth(app);
  fs = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager(), cacheSizeBytes: CACHE_SIZE_UNLIMITED })
  });
  if (window.PO_EMULATOR) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(fs, '127.0.0.1', 8080);
    window.__testLogin = email => signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true })));
  }
  return true;
}

export const user = () => auth && auth.currentUser;
export function watchUser(fn) { onAuthStateChanged(auth, fn); }
export function login() { return signInWithPopup(auth, new GoogleAuthProvider()); }
/* Sign out also removes the copy of the data from this device. Saves not sent yet would be lost, so they must be sent first. */
const WIPE = 'po.wipe', UNSENT = 'po.unsent';
export async function logout() {
  const sent = await Promise.race([waitForPendingWrites(fs).then(() => true, () => false), new Promise(r => setTimeout(() => r(false), 4000))]);
  if (!sent) throw new UserError('Not signed out: some saves are still waiting on this device. Connect to the internet, wait for "all saved", then sign out.');
  sync.leaving = true;
  localStorage.setItem(WIPE, '1'); // if the app is closed half way, the next opening finishes it
  stop();
  await signOut(auth);
  await wipe();
  location.reload();
}
async function wipe() {
  try { await terminate(fs); await clearIndexedDbPersistence(fs); } catch (e) { return false; } // another tab still has it open
  localStorage.removeItem(WIPE);
  return true;
}
/** Before anything is loaded: finish a removal that was interrupted. Waits while another tab of the app is open. */
export async function finishWipe(onWait) {
  if (!localStorage.getItem(WIPE)) return;
  for (;;) {
    try { await clearIndexedDbPersistence(fs); localStorage.removeItem(WIPE); return; } catch (e) { onWait && onWait(); }
    await new Promise(r => setTimeout(r, 2000));
  }
}
/** The server refused this user: remove the copy on this device, unless saves are still waiting in it. */
export async function dropLocalCopy() {
  stop();
  Object.keys(COLL).forEach(k => store[k].clear());
  if (localStorage.getItem(UNSENT)) return;
  localStorage.setItem(WIPE, '1');
  await wipe();
}
export const authForTest = () => auth;

/* ── Loading: local copy first (instant, works offline), then only what changed on the server ── */
const KEY_OF = Object.fromEntries(Object.entries(COLL).map(([k, c]) => [c, k]));
const unsubs = [];

export async function start(onDenied) {
  const t0 = performance.now();
  // 1) everything already on this device
  await Promise.all(Object.entries(COLL).map(async ([k, c]) => {
    let snap;
    try { snap = await getDocsFromCache(collection(fs, c)); } catch (e) { return; }
    snap.forEach(d => store[k].set(d.id, strip(d.data())));
    store['_max_' + k] = maxU(snap);
  }));
  try { const c = await getDocFromCache(doc(fs, 'config', 'main')); if (c.exists()) { applyConfig(c.data()); cfgKnown = true; } } catch (e) { /* first time */ }
  sync.loaded = true; sync.loadMs = Math.round(performance.now() - t0);
  changed(); syncChanged();

  // 2) live updates: only rows changed since the newest one we have (10 minutes overlap for safety)
  Object.entries(COLL).forEach(([k, c]) => {
    const since = Timestamp.fromMillis(Math.max(0, (store['_max_' + k] || 0) - 10 * 60 * 1000));
    // includeMetadataChanges: without it there is no event when the copy here was already up to date
    unsubs.push(onSnapshot(query(collection(fs, c), where('_u', '>=', since)), { includeMetadataChanges: true }, snap => {
      let n = 0;
      snap.docChanges().forEach(ch => { if (ch.type !== 'removed') { store[k].set(ch.doc.id, strip(ch.doc.data())); n++; } });
      if (!snap.metadata.fromCache) { accessOk(); if (!sync.fromServer) { sync.fromServer = true; syncChanged(); } }
      setFresh(k, !snap.metadata.fromCache);
      if (n) changed();
    }, e => handleErr(e, onDenied)));
  });
  unsubs.push(onSnapshot(doc(fs, 'config', 'main'), { includeMetadataChanges: true }, d => {
    if (!d.metadata.fromCache && !sync.fromServer) { sync.fromServer = true; syncChanged(); }
    if (d.exists() && !d.metadata.hasPendingWrites) { applyConfig(d.data()); cfgKnown = true; changed(); }
    if (!d.metadata.fromCache) cfgKnown = true; // a new database has no settings yet: the defaults are right
    setFresh('config', !d.metadata.fromCache && !d.metadata.hasPendingWrites);
  }, e => handleErr(e, onDenied)));
  track(waitForPendingWrites(fs)); // saves made offline before the app was closed
}
/** Reconnect now (phones can wait a long time before retrying after the internet comes back). */
let kicking = false;
export async function reconnect() {
  if (!fs || kicking || !navigator.onLine) return;
  kicking = true;
  try { await disableNetwork(fs); await enableNetwork(fs); } catch (e) { /* ignore */ }
  kicking = false;
}
export function stop() { unsubs.splice(0).forEach(u => u()); fresh.clear(); }

function handleErr(e, onDenied) {
  if (e && e.code === 'permission-denied') { onDenied && onDenied(); return; }
  sync.error = (e && e.message) || String(e); syncChanged();
}
function maxU(snap) {
  let m = 0;
  snap.forEach(d => { if (d.metadata.hasPendingWrites) return; const u = d.get('_u'); if (u && u.toMillis) m = Math.max(m, u.toMillis()); });
  return m;
}
function strip(d) { const o = Object.assign({}, d); delete o._u; delete o._by; return addAdded(o); }

/* ── Ticks and notes added on two devices at once (offline) are both kept ──
   A comma list (sessions, staff, roles) or a note that only grew is also saved as one entry per added value in _add.
   Two devices write different entries, so the server keeps both; on reading, the entries are added back to the field. */
const ADD = { visits: ['SessionTypes', 'StaffNames', 'StaffInvolved'] };
const NOTE = 'Notes', SEP = ' | ';
const key = v => encodeURIComponent(v).replace(/\./g, '%2E');
function addAdded(o) {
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
  if (types) o.Department = department(store, asList(o.SessionTypes)) || o.Department || '';
  return o;
}
/** The _add entries for one save: values added to a list, text added to the notes. A value taken away clears that field's entries. */
function addEntries(c, old, data) {
  const out = {};
  (ADD[c] || []).forEach(f => {
    const was = asList(old && old[f]), now = asList(data[f]);
    if (was.some(v => !now.includes(v))) { out[f] = deleteField(); return; }
    const more = now.filter(v => !was.includes(v));
    if (more.length) out[f] = Object.fromEntries(more.map(v => [key(v), true]));
  });
  const was = String((old && old[NOTE]) || ''), now = String(data[NOTE] || '');
  if (now !== was && (old || c === 'visits')) {
    if (now.startsWith(was ? was + SEP : '') && now.length > was.length) out[NOTE] = { [Date.now().toString(36) + Math.random().toString(36).slice(2, 6)]: was ? now.slice(was.length + SEP.length) : now };
    else if (old) out[NOTE] = deleteField(); // notes rewritten in an edit form: what is in the box is the note
  }
  return Object.keys(out).length ? { _add: out } : {};
}
function applyConfig(c) {
  const def = defaultConfig();
  store.cfg = { lists: Object.assign(def.lists, c.lists || {}), deptMap: c.deptMap || def.deptMap, staff: c.staff || def.staff,
    settings: Object.assign(def.settings, c.settings || {}), emails: c.emails || [] };
}

/* ── Saving: memory first (instant), Firestore in the background (sent later if offline) ── */
export function save(writes, logAction, logDetails) {
  if (!writes || !writes.length) return;
  const who = (user() && user().email) || '';
  // a new row is sent whole; for a row that exists only the changed fields are sent, so another device's changes to the rest stay.
  // Always merged into what is on the server: a visit opened on two devices offline has the same ID on both (see dayId) and becomes one row.
  const before = writes.map(([c, id]) => store[KEY_OF[c]].get(id));
  writes.forEach(([c, id, data]) => store[KEY_OF[c]].set(id, Object.assign({}, data)));
  changed();
  for (let i = 0; i < writes.length; i += 400) {
    const b = writeBatch(fs);
    writes.slice(i, i + 400).forEach(([c, id, data], j) => {
      const old = before[i + j], stamp = { _u: serverTimestamp(), _by: who };
      const k = KEY_OF[c], extra = addEntries(k, old, data);
      if (!old) { b.set(doc(fs, c, id), Object.assign({}, clean(data), extra, stamp), { merge: true }); return; }
      const ch = changesOnly(clean(old), clean(data));
      b.set(doc(fs, c, id), Object.assign(ch.set, Object.fromEntries(ch.remove.map(f => [f, deleteField()])), extra, stamp), { merge: true });
    });
    if (logAction && i === 0) b.set(doc(collection(fs, 'log')), { When: new Date().toISOString(), Who: who, Action: logAction, Details: String(logDetails || '').slice(0, 500) });
    track(b.commit());
  }
}
function clean(o) { const r = {}; Object.keys(o).forEach(k => { if (o[k] !== undefined && k !== 'missing' && k !== 'AssessNo') r[k] = o[k]; }); return r; }
function track(p) {
  sync.pending++; localStorage.setItem(UNSENT, '1'); syncChanged();
  const done = () => { if (!--sync.pending) localStorage.removeItem(UNSENT); };
  p.then(() => { done(); sync.error = ''; syncChanged(); })
    .catch(e => { done(); sync.error = 'Could not save on the server: ' + (e.code || e.message); syncChanged(); });
}

/** Saves only the parts that were changed (c), never the built-in defaults of a device that has not received the settings yet. */
export function saveConfig(c) {
  if (!cfgKnown) throw new UserError('Not saved: the settings have not arrived on this device yet. Wait until it says "all saved", then try again.');
  const part = JSON.parse(JSON.stringify(c));
  const lists = part.lists;
  if (lists) part.lists = changesOnly(store.cfg.lists, lists).set; // each list on its own: two people can change two lists
  store.cfg = Object.assign({}, store.cfg, part, lists ? { lists } : {}, part.settings ? { settings: Object.assign({}, store.cfg.settings, part.settings) } : {});
  changed();
  track(setDoc(doc(fs, 'config', 'main'), Object.assign({}, part, { _u: serverTimestamp() }), { merge: true }));
}
export function saveAccess(emails) {
  store.cfg.emails = emails; changed();
  const p = setDoc(doc(fs, 'config', 'access'), { emails, _u: serverTimestamp() });
  track(p);
  return p;
}
export function watchAccess(fn) {
  return onSnapshot(doc(fs, 'config', 'access'), d => fn(d.exists() ? (d.data().emails || []) : []), () => fn(null));
}
export { addDoc };
