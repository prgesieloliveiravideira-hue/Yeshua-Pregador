import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { initPWAInstallListener } from './utils/pwaInstall.ts';
import './index.css';

initPWAInstallListener();

if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  registerSW({
    immediate: false,
    onNeedRefresh() {
      // Never force-reload active preaching or projection screens; update applies naturally on next fresh start.
    },
    onRegisterError(error) {
      console.warn('[PWA] Falha ao registrar service worker:', error);
    },
  });
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
