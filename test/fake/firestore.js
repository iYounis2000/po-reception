/** A pretend Firestore for test/sync.mjs. window.F says what is on this device and what the server answers, and when:
 *  { cache: {table: {id: row}}, cfgCache, server: { table or 'main': { delay, docs | doc | deny } }, waiting } */
const F = window.F; window.W = []; // W = everything the app tried to save
const wiped = () => localStorage.getItem('fake.wiped');
export const persistentLocalCache = () => {}, persistentMultipleTabManager = () => {}, initializeFirestore = () => ({}), CACHE_SIZE_UNLIMITED = -1,
  connectFirestoreEmulator = () => {}, addDoc = () => {}, where = () => {}, serverTimestamp = () => 'TS', deleteField = () => 'DELETE', disableNetwork = async () => {}, enableNetwork = async () => {};
export const waitForPendingWrites = () => F.waiting ? new Promise(() => {}) : Promise.resolve();
export const terminate = async () => {};
export const clearIndexedDbPersistence = async () => { localStorage.setItem('fake.wiped', '1'); };
export const Timestamp = { fromMillis: m => m };
let n = 0;
export const collection = (f, c) => ({ c }), doc = (x, c, id) => c ? { c, id } : { c: x.c, id: 'auto' + n++ }, query = q => q;
const snap = (id, d) => ({ id, data: () => d, get: k => d[k], metadata: { hasPendingWrites: false, fromCache: false }, exists: () => !!d });
export const getDocsFromCache = async q => wiped() ? [] : Object.entries((F.cache || {})[q.c] || {}).map(([i, d]) => snap(i, d));
export const getDocFromCache = async () => { if (!F.cfgCache || wiped()) throw new Error('not here'); return snap('main', F.cfgCache); };
export const onSnapshot = (q, a, b, c) => {
  const next = typeof a === 'function' ? a : b, fail = typeof a === 'function' ? b : c, s = (F.server || {})[q.id || q.c];
  (window.L = window.L || {})[q.id || q.c] = d => q.id ? next(snap(q.id, d)) : next({ docChanges: () => Object.entries(d).map(([i, x]) => ({ type: 'added', doc: snap(i, x) })), metadata: { fromCache: false } }); // window.L.table({id: row}) = a change from another device
  if (!s) return () => {};
  const t = setTimeout(() => {
    if (s.deny) return fail({ code: 'permission-denied' });
    if (q.id) return next(snap(q.id, s.doc));
    next({ docChanges: () => Object.entries(s.docs || {}).map(([i, d]) => ({ type: 'added', doc: snap(i, d) })), metadata: { fromCache: false } });
  }, s.delay || 0);
  return () => clearTimeout(t);
};
export const setDoc = async (r, d) => { window.W.push([r.c + '/' + r.id, d]); };
export const writeBatch = () => { const o = []; return { set: (r, d) => o.push([r.c + '/' + r.id, d]), update: (r, d) => o.push([r.c + '/' + r.id, d]), commit: async () => { window.W.push(...o); } }; };
