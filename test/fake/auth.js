const auth = { currentUser: localStorage.getItem('fake.out') ? null : { email: 'tester@example.org' } };
let cb = () => {};
export const getAuth = () => auth;
export class GoogleAuthProvider {}
export const signInWithPopup = async () => {}, signInWithCredential = async () => {}, connectAuthEmulator = () => {};
export const onAuthStateChanged = (a, fn) => { cb = fn; setTimeout(() => fn(auth.currentUser), 0); };
export const signOut = async () => { localStorage.setItem('fake.out', '1'); auth.currentUser = null; cb(null); };
