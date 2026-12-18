// 시뮬레이터용 가짜 로그인. 창마다 정해진 계정으로 바로 로그인된 것처럼 군다.
export function getAuth() { return {}; }
export function onAuthStateChanged(auth, cb) {
  auth.notify = user => { auth.currentUser = user; cb(user); };
  const login = () => auth.notify(window.__cfg.signedOut ? null :
    { uid: window.__cfg.uid, providerData: [{ providerId: 'password' }] });
  if (window.__cfg.loginReady) window.__cfg.loginReady.then(login);
  else setTimeout(login, 0);
  return () => {};
}
const never = () => new Promise(() => {});
export const createUserWithEmailAndPassword = never;
export const signInWithEmailAndPassword = never;
export async function signInAnonymously(auth) {
  if (auth.persistence !== browserSessionPersistence) throw new Error('게스트 세션 설정 누락');
  auth.notify({uid:'temporaryGuest', isAnonymous:true, providerData:[]});
  return {user:auth.currentUser};
}
export const setPersistence = async (auth, mode) => { auth.persistence = mode; };
export const browserSessionPersistence = 'session';
export const browserLocalPersistence = 'local';
export const signInWithPopup = never;
export const signInWithRedirect = never;
export const signOut = async auth => auth.notify(null);
export const getRedirectResult = () => Promise.resolve(null);
export class GoogleAuthProvider {}
