/**
 * Cross-browser defensive helpers for Web APIs that may throw SecurityError,
 * be unavailable in private browsing / WebViews / Opera Mini, or differ across
 * older Chrome, Safari, Firefox, Edge, and Opera versions.
 */

export function safeStorageGet(kind: 'local' | 'session', key: string): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const store = kind === 'local' ? window.localStorage : window.sessionStorage;
    return store ? store.getItem(key) : null;
  } catch {
    return null;
  }
}

export function safeStorageSet(kind: 'local' | 'session', key: string, value: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const store = kind === 'local' ? window.localStorage : window.sessionStorage;
    if (!store) return false;
    store.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function safeStorageRemove(kind: 'local' | 'session', key: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const store = kind === 'local' ? window.localStorage : window.sessionStorage;
    if (!store) return false;
    store.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export function safeMatchMedia(query: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
  } catch {
    return false;
  }
}

/**
 * Scroll cleanly to top across every browser (avoids older Safari/Chrome throwing
 * on `behavior: 'instant'` or options-object overloads).
 */
export function safeScrollToTop(): void {
  if (typeof window === 'undefined') return;
  try {
    window.scrollTo(0, 0);
  } catch {
    try {
      if (document.documentElement) document.documentElement.scrollTop = 0;
      if (document.body) document.body.scrollTop = 0;
    } catch {
      // ignore
    }
  }
}

/**
 * Copy text using Clipboard API when available, with a universal textarea +
 * execCommand('copy') fallback for older browsers, Opera Mini, and non-HTTPS contexts.
 */
export async function safeCopyToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy copy path
    }
  }

  if (typeof document === 'undefined' || !document.body) return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return Boolean(copied);
  } catch {
    return false;
  }
}

/**
 * Safely unregister service workers and clear HTTP/Workbox caches (never touches
 * IndexedDB offline study decks) before reloading to recover from stale deployments.
 */
export async function clearAppCachesAndReload(): Promise<void> {
  try {
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister().catch(() => false)));
    }
  } catch {
    // ignore
  }

  try {
    if (typeof caches !== 'undefined' && typeof caches.keys === 'function') {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k).catch(() => false)));
    }
  } catch {
    // ignore
  }

  if (typeof window !== 'undefined') {
    window.location.reload();
  }
}
