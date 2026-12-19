/** Demo version of db.js: no Firebase. Data stays in this browser only (for trying the app). */
import { COLL, emptyStore, defaultConfig } from './logic.js';
export const configured = true;
export const store = emptyStore();
const KEY = 'po-demo-data';
const listeners = new Set(); export const onChange = fn => listeners.add(fn);
const changed = () => { persist(); setTimeout(() => listeners.forEach(fn => fn()), 0); };
export const sync = { pending: 0, error: '', loaded: false, fromServer: true, loadMs: 0 };
const syncL = new Set(); export const onSync = fn => { syncL.add(fn); fn(sync); };
let me = null; let userFn = null;
export function init() { return true; }
export const user = () => me;
export function watchUser(fn) { userFn = fn; me = { email: 'demo@example.org' }; setTimeout(() => fn(me), 0); }
export function login() { me = { email: 'demo@example.org' }; userFn(me); return Promise.resolve(); }
export function logout() { try { localStorage.removeItem(KEY); } catch (e) {} location.reload(); return Promise.resolve(); }
function persist() { try { const o = { cfg: store.cfg }; Object.keys(COLL).forEach(k => { o[k] = Array.from(store[k].entries()); }); localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) { /* storage blocked */ } }
export async function start() {
  try { const o = JSON.parse(localStorage.getItem(KEY) || 'null'); if (o) { store.cfg = Object.assign(defaultConfig(), o.cfg); Object.keys(COLL).forEach(k => { store[k] = new Map(o[k] || []); }); } } catch (e) { /* fresh */ }
  sync.loaded = true; changed(); syncL.forEach(f => f(sync));
}
export function stop() {}
export const isFresh = () => true;
export const access = Promise.resolve();
export async function finishWipe() {}
export async function dropLocalCopy() {}
export function save(writes) { const KEY_OF = Object.fromEntries(Object.entries(COLL).map(([k, c]) => [c, k])); writes.forEach(([c, id, d]) => store[KEY_OF[c]].set(id, Object.assign({}, d))); changed(); }
export function saveConfig(c) { store.cfg = Object.assign({}, store.cfg, c); changed(); }
export function saveAccess(emails) { store.cfg.emails = emails; changed(); return Promise.resolve(); }
export function watchAccess(fn) { setTimeout(() => fn(store.cfg.emails || ['demo@example.org']), 0); return () => {}; }
export function reconnect() {}
