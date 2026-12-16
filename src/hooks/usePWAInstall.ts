import { useEffect, useState } from 'react';
import { safeMatchMedia, safeStorageGet, safeStorageRemove, safeStorageSet } from '../lib/browserCompat';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const INSTALLED_STORAGE_KEY = 'csc103_pwa_installed';

function detectInitialInstalled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const standalone =
      safeMatchMedia('(display-mode: standalone)') ||
      safeMatchMedia('(display-mode: window-controls-overlay)') ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    if (standalone) return true;
    return safeStorageGet('local', INSTALLED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(detectInitialInstalled);
  const [isIOS, setIsIOS] = useState(false);
  const [updateAvailable, setUpdateAvailable] = useState(false);

  useEffect(() => {
    const isStandalone =
      safeMatchMedia('(display-mode: standalone)') ||
      safeMatchMedia('(display-mode: window-controls-overlay)') ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    if (isStandalone) {
      setIsInstalled(true);
      safeStorageSet('local', INSTALLED_STORAGE_KEY, '1');
    }

    try {
      const navAny = window.navigator as unknown as {
        getInstalledRelatedApps?: () => Promise<Array<{ platform?: string }>>;
      };
      if (typeof navAny.getInstalledRelatedApps === 'function') {
        navAny
          .getInstalledRelatedApps()
          .then((apps) => {
            if (Array.isArray(apps) && apps.length > 0) {
              setIsInstalled(true);
            }
          })
          .catch(() => {
            // ignore browser restriction
          });
      }
    } catch {
      // ignore
    }

    const ua = (window.navigator?.userAgent || '').toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setIsInstalled(false);
      safeStorageRemove('local', INSTALLED_STORAGE_KEY);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
      safeStorageSet('local', INSTALLED_STORAGE_KEY, '1');
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    // Register & monitor service worker safely without ever throwing in restricted / private / legacy browsers
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      try {
        const attachUpdateListener = (reg: ServiceWorkerRegistration | undefined) => {
          if (!reg) return;
          if (reg.waiting) setUpdateAvailable(true);
          reg.addEventListener('updatefound', () => {
            const installing = reg.installing;
            if (!installing) return;
            installing.addEventListener('statechange', () => {
              if (installing.state === 'installed' && navigator.serviceWorker.controller) {
                setUpdateAvailable(true);
              }
            });
          });
        };

        if (import.meta.env.PROD) {
          navigator.serviceWorker
            .register('/sw.js', { scope: '/' })
            .then(attachUpdateListener)
            .catch(() => {
              // Service worker blocked (private mode / Opera Mini / WebView) — degrade gracefully
            });
        } else {
          navigator.serviceWorker
            .getRegistration()
            .then(attachUpdateListener)
            .catch(() => {
              // ignore
            });
        }
      } catch {
        // ignore unsupported browser restrictions
      }
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    try {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        setIsInstalled(true);
        setDeferredPrompt(null);
        return true;
      }
    } catch {
      // ignore cancelled/unsupported prompt
    }
    return false;
  };

  const applyUpdate = async () => {
    try {
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg?.waiting) {
          reg.waiting.postMessage({ type: 'SKIP_WAITING' });
        }
      }
    } catch {
      // ignore
    }
    window.location.reload();
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    updateAvailable,
    install,
    applyUpdate,
  };
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return isOnline;
}
