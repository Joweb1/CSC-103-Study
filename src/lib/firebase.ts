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

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return Promise.race([
    promise.catch(() => fallback),
    new Promise<T>((resolve) => {
      timer = setTimeout(() => resolve(fallback), timeoutMs);
    }),
  ]).finally(() => {
    if (timer !== null) clearTimeout(timer);
  });
}

async function waitForAuthReady(instance: Auth, timeoutMs = 2500): Promise<void> {
  if (typeof instance.authStateReady !== 'function') return;
  await withTimeout(instance.authStateReady(), timeoutMs, undefined);
}

export async function getOptionalIdToken(): Promise<string | null> {
  if (!authInstance) return null;
  try {
    await waitForAuthReady(authInstance, 2500);
    const user = authInstance.currentUser;
    if (!user) return null;
    // Never let a slow/blocked Google token refresh hang public or guest API calls
    return await withTimeout(user.getIdToken(), 2500, null);
  } catch {
    return null;
  }
}

export interface ApiFetchOptions extends RequestInit {
  timeoutMs?: number;
  /** Skip waiting for Firebase Auth token on purely public read endpoints */
  skipAuth?: boolean;
  /** Automatic retries on Render cold-start 502/503/504 or transient network drops (defaults to 2 for GET) */
  retries?: number;
}

const RETRYABLE_HTTP_STATUSES = new Set([502, 503, 504]);

function delayMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function apiFetch(input: string, init: ApiFetchOptions = {}): Promise<Response> {
  const {
    timeoutMs = 25_000,
    skipAuth = false,
    retries,
    signal: callerSignal,
    ...rest
  } = init;

  const method = (rest.method || 'GET').toUpperCase();
  const maxRetries = retries ?? (method === 'GET' || method === 'HEAD' ? 2 : 0);

  const token = skipAuth ? null : await getOptionalIdToken();
  const headers = new Headers(rest.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (typeof rest.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let lastError: unknown = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    if (callerSignal?.aborted) {
      throw new DOMException('Request aborted', 'AbortError');
    }

    let controller: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const effectiveSignal =
      !callerSignal && typeof AbortController !== 'undefined' && timeoutMs > 0
        ? ((controller = new AbortController()),
          (timer = setTimeout(() => controller?.abort(), timeoutMs)),
          controller.signal)
        : callerSignal;

    try {
      const response = await fetch(input, { ...rest, headers, signal: effectiveSignal });
      if (timer !== null) clearTimeout(timer);

      if (attempt < maxRetries && RETRYABLE_HTTP_STATUSES.has(response.status)) {
        await delayMs(1500 * (attempt + 1));
        continue;
      }
      return response;
    } catch (err) {
      if (timer !== null) clearTimeout(timer);
      lastError = err;
      if (callerSignal?.aborted || attempt >= maxRetries) {
        throw err;
      }
      await delayMs(1500 * (attempt + 1));
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Network request failed');
}
