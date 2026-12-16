import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

let appInstance: FirebaseApp | null = null;
let authInstance: Auth | null = null;

try {
  appInstance = getApps().length ? getApp() : initializeApp(firebaseConfig);
  authInstance = getAuth(appInstance);
} catch (err) {
  console.warn('Firebase Auth initialization degraded (guest/offline mode remains active):', err);
}

export const auth: Auth | null = authInstance;
export const googleAuthProvider = new GoogleAuthProvider();
googleAuthProvider.setCustomParameters({ prompt: 'select_account' });

export const signInWithGoogle = async () => {
  if (!authInstance) {
    throw new Error('Google Sign-In is unavailable in this browser mode. Please enable cookies/storage or use Chrome, Firefox, Edge, or Safari.');
  }
  return signInWithPopup(authInstance, googleAuthProvider);
};

export const logOut = async () => {
  if (!authInstance) return;
  try {
    await signOut(authInstance);
  } catch {
    // ignore sign-out error in restricted browsers
  }
};

export const signOutUser = logOut;

export const subscribeAuth = (cb: (user: User | null) => void) => {
  if (!authInstance) {
    // Immediately resolve auth as signed-out so the app never hangs on loading
    const timer = typeof window !== 'undefined' ? window.setTimeout(() => cb(null), 0) : null;
    return () => {
      if (timer !== null && typeof window !== 'undefined') window.clearTimeout(timer);
    };
  }
  try {
    return onAuthStateChanged(
      authInstance,
      cb,
      () => {
        cb(null);
      }
    );
  } catch {
    cb(null);
    return () => {};
  }
};

async function waitForAuthReady(instance: Auth, timeoutMs = 3000): Promise<void> {
  if (typeof instance.authStateReady !== 'function') return;
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    await Promise.race([
      instance.authStateReady().catch(() => undefined),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

export async function getOptionalIdToken(): Promise<string | null> {
  if (!authInstance) return null;
  try {
    await waitForAuthReady(authInstance, 3000);
    const user = authInstance.currentUser;
    if (!user) return null;
    return await user.getIdToken();
  } catch {
    return null;
  }
}

export interface ApiFetchOptions extends RequestInit {
  timeoutMs?: number;
}

export async function apiFetch(input: string, init: ApiFetchOptions = {}): Promise<Response> {
  const { timeoutMs = 20000, signal: callerSignal, ...rest } = init;
  const token = await getOptionalIdToken();
  const headers = new Headers(rest.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (typeof rest.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  // Use AbortController (supported since Chrome 66 / Safari 12.1) when caller didn't supply a signal
  if (!callerSignal && typeof AbortController !== 'undefined' && timeoutMs > 0) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(input, { ...rest, headers, signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  return fetch(input, { ...rest, headers, signal: callerSignal });
}
