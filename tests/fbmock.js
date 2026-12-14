// A tiny fake of the Firebase 11 modules Fuel Log imports (app, auth, firestore), for tests/smoke.js.
// The test serves this file for every https://www.gstatic.com/firebasejs/... URL. The three module copies share window.__FBM.
// Signed-in user and inbox docs live in localStorage ('__fbUser', '__fbDocs') so the test can seed and inspect them, and a reload keeps them.
const W = window;
const ls = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e){ return null; } };
const M = W.__FBM || (W.__FBM = {
  user: ls('__fbUser'), cbs: [], reads: 0, deletes: [], sets: [],
  docs: () => ls('__fbDocs') || {},
  put: d => localStorage.setItem('__fbDocs', JSON.stringify(d)),
  setUser(u){ this.user = u; localStorage.setItem('__fbUser', JSON.stringify(u)); this.cbs.forEach(cb => cb(u)); },
});
const fail = code => { const e = new Error(code); e.code = code; return e; };

export const initializeApp = config => ({ config });
export const getAuth = () => ({});
export const getFirestore = () => ({});
export const getRedirectResult = async () => null;
export const onAuthStateChanged = (auth, cb) => { M.cbs.push(cb); setTimeout(() => cb(M.user), 0); return () => {}; };
export class GoogleAuthProvider {}
export const signInWithPopup = async () => { if (M.popup) throw fail(M.popup); M.setUser({ uid: 'u1', email: 'cook@example.com', emailVerified: true }); return {}; };
export const signInWithRedirect = async () => { M.redirected = true; };
export const signInWithEmailAndPassword = async (auth, email, pass) => {
  if (pass !== 'right-pass') throw fail('auth/invalid-credential');
  M.setUser({ uid: 'u1', email, emailVerified: true }); return {};
};
export const signOut = async () => { M.setUser(null); };

export const collection = (db, ...p) => ({ path: p.join('/') });
export const doc = (db, ...p) => ({ path: p.join('/'), id: p[p.length - 1] });
export const getDocs = async ref => {
  M.reads++;
  if (M.denied) throw fail('permission-denied');
  const d = M.docs(), pre = ref.path + '/';
  return { docs: Object.keys(d).filter(k => k.startsWith(pre) && !k.slice(pre.length).includes('/')).map(k => ({ id: k.slice(pre.length), data: () => JSON.parse(JSON.stringify(d[k])) })) };
};
export const deleteDoc = async ref => { const d = M.docs(); delete d[ref.path]; M.put(d); M.deletes.push(ref.path); };
export const setDoc = async (ref, data) => { const d = M.docs(); d[ref.path] = JSON.parse(JSON.stringify(data)); M.put(d); M.sets.push(ref.path); };
