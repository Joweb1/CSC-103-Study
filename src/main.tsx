import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { AppErrorBoundary } from './components/ErrorBoundary.tsx';
import { safeStorageGet, safeStorageSet } from './lib/browserCompat.ts';
import './index.css';

declare global {
  interface Window {
    __CSC103_MOUNTED__?: boolean;
  }
}

// Recover automatically once if a dynamic chunk fails to load after a new deployment
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', () => {
    const key = 'csc103_chunk_reload_at';
    const last = Number(safeStorageGet('session', key) || '0');
    if (Date.now() - last > 15_000) {
      safeStorageSet('session', key, String(Date.now()));
      window.location.reload();
    }
  });
}

const rootEl = document.getElementById('root');
if (rootEl) {
  window.__CSC103_MOUNTED__ = true;
  createRoot(rootEl).render(
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  );
}
