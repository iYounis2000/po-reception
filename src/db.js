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
  connectFirestoreEmulator, setDoc, addDoc, waitForPendingWrites, disableNetwork, enableNetwork, terminate, clearIndexedDbPersistence
} from 'firebase/firestore';
import { COLL, emptyStore, defaultConfig, UserError } from './logic.js';

const cfg = window.PO_FIREBASE_CONFIG;
export const configured = !!(cfg && cfg.apiKey && !/PASTE/.test(cfg.apiKey));
let app, auth, fs;
export const store = emptyStore();
const listeners = new Set();
export const onChange = fn => listeners.add(fn);
let changeTimer = null;
function changed() { clearTimeout(changeTimer); changeTimer = setTimeout(() => listeners.forEach(fn => fn()), 60); }

/* fresh[k]: collection k has been read from the server in this session (not only the copy on this device).
   cfgFromServer: the settings document has been read from the server (or the server said there is none yet). */
export const sync = { pending: 0, error: '', loaded: false, fromServer: false, cfgFromServer: false, fresh: {} };
const syncListeners = new Set();
export const onSync = fn => syncListeners.add(fn);
const syncChanged = () => syncListeners.forEach(fn => fn(sync));

const WIPE = 'po.wipe';
export let wipePending = false;
export async function init() {
  if (!configured) return false;
  app = initializeApp(cfg);
  auth = getAuth(app);
  fs = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager(), cacheSizeBytes: CACHE_SIZE_UNLIMITED })
  });
  // the last sign-out or removal could not delete the saved data yet (another tab had it open): do it now, before anything is read
  if (localStorage.getItem(WIPE)) {
    try { await clearIndexedDbPersistence(fs); localStorage.removeItem(WIPE); } catch (e) { wipePending = true; }
  }
  if (window.PO_EMULATOR) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(fs, '127.0.0.1', 8080);
    window.__testLogin = email => signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true })));
  }
  return true;
}

export const user = () => auth && auth.currentUser;
let hadUser = false;
export function watchUser(fn) {
  onAuthStateChanged(auth, u => {
    // signed out (here or in another tab): no patient data may stay on this device
    if (!u && hadUser) { hadUser = false; wipeLocal().then(() => fn(null)); return; }
    if (u) hadUser = true;
    fn(u);
  });
}
export function login() { return signInWithPopup(auth, new GoogleAuthProvider()); }
export async function logout() { localStorage.setItem(WIPE, '1'); await signOut(auth); }
/** Delete every saved record from this device (memory and the browser database). Used on sign-out and when access is removed. */
let wiping = false;
export async function wipeLocal(reload = true) {
  if (wiping) return;
  wiping = true;
  localStorage.setItem(WIPE, '1');
  stop();
  Object.keys(COLL).forEach(k => store[k].clear());
  Object.assign(store, { cfg: defaultConfig() });
  try {
    await terminate(fs);
    await clearIndexedDbPersistence(fs);
    localStorage.removeItem(WIPE);
  } catch (e) { wipePending = true; /* another tab still has it open: done on the next start (see init) */ }
  if (reload) location.reload();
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
  try { const c = await getDocFromCache(doc(fs, 'config', 'main')); if (c.exists()) applyConfig(c.data()); } catch (e) { /* first time */ }
  sync.loaded = true; sync.loadMs = Math.round(performance.now() - t0);
  changed(); syncChanged();

  // 2) live updates: only rows changed since the newest one we have (10 minutes overlap for safety)
  Object.entries(COLL).forEach(([k, c]) => {
    const since = Timestamp.fromMillis(Math.max(0, (store['_max_' + k] || 0) - 10 * 60 * 1000));
    unsubs.push(onSnapshot(query(collection(fs, c), where('_u', '>=', since)), { includeMetadataChanges: true }, snap => {
      let n = 0;
      snap.docChanges().forEach(ch => { if (ch.type !== 'removed') { store[k].set(ch.doc.id, strip(ch.doc.data())); n++; } });
      if (!snap.metadata.fromCache && !sync.fresh[k]) { sync.fromServer = true; sync.fresh[k] = true; syncChanged(); n++; }
      if (n) changed();
    }, e => handleErr(e, onDenied)));
  });
  unsubs.push(onSnapshot(doc(fs, 'config', 'main'), { includeMetadataChanges: true }, d => {
    if (d.exists() && !d.metadata.hasPendingWrites) { applyConfig(d.data()); changed(); }
    if (!d.metadata.fromCache && !sync.cfgFromServer) { sync.fromServer = true; sync.cfgFromServer = true; syncChanged(); changed(); }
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
export function stop() { unsubs.splice(0).forEach(u => u()); }

function handleErr(e, onDenied) {
  if (e && e.code === 'permission-denied') { onDenied && onDenied(); return; }
  sync.error = (e && e.message) || String(e); syncChanged();
}
function maxU(snap) {
  let m = 0;
  snap.forEach(d => { if (d.metadata.hasPendingWrites) return; const u = d.get('_u'); if (u && u.toMillis) m = Math.max(m, u.toMillis()); });
  return m;
}
function strip(d) { const o = Object.assign({}, d); delete o._u; delete o._by; return o; }
function applyConfig(c) {
  const def = defaultConfig();
  store.cfg = { lists: Object.assign(def.lists, c.lists || {}), deptMap: c.deptMap || def.deptMap, staff: c.staff || def.staff,
    settings: Object.assign(def.settings, c.settings || {}), emails: c.emails || [] };
}

/* ── Saving: memory first (instant), Firestore in the background (sent later if offline) ── */
export function save(writes, logAction, logDetails) {
  if (!writes || !writes.length) return;
  const who = (user() && user().email) || '';
  writes.forEach(([c, id, data]) => store[KEY_OF[c]].set(id, Object.assign({}, data)));
  changed();
  for (let i = 0; i < writes.length; i += 400) {
    const b = writeBatch(fs);
    writes.slice(i, i + 400).forEach(([c, id, data]) => b.set(doc(fs, c, id), Object.assign({}, clean(data), { _u: serverTimestamp(), _by: who })));
    if (logAction && i === 0) b.set(doc(collection(fs, 'log')), { When: new Date().toISOString(), Who: who, Action: logAction, Details: String(logDetails || '').slice(0, 500) });
    track(b.commit());
  }
}
function clean(o) { const r = {}; Object.keys(o).forEach(k => { if (o[k] !== undefined && k !== 'missing' && k !== 'AssessNo') r[k] = o[k]; }); return r; }
function track(p) {
  sync.pending++; syncChanged();
  p.then(() => { sync.pending--; sync.error = ''; syncChanged(); })
    .catch(e => { sync.pending--; sync.error = 'Could not save on the server: ' + (e.code || e.message); syncChanged(); });
}

export function saveConfig(c) {
  // a new device must never save its built-in defaults over the real settings before they have arrived
  if (!sync.cfgFromServer) throw new UserError('Settings have not loaded from the server yet. Connect to the internet, wait for "Online", then save again.');
  store.cfg = Object.assign({}, store.cfg, c);
  changed();
  track(setDoc(doc(fs, 'config', 'main'), Object.assign(JSON.parse(JSON.stringify({ lists: store.cfg.lists, deptMap: store.cfg.deptMap, staff: store.cfg.staff, settings: store.cfg.settings })), { _u: serverTimestamp() }), { merge: true }));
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
