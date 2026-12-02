import { initPublicAnalytics } from './lib/publicAnalytics';
import { renderPublicLandingFallback } from './lib/publicLandingFallback';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import ErrorBoundary from './components/ErrorBoundary.tsx';
import './index.css';
import { initCapacitor, isNative } from './lib/capacitor';
import { initPostHog } from './lib/posthog';
import { initSentry } from './lib/sentry';
import { logGlobalError } from './lib/tabDiagnostics';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './lib/queryClient';

// Defer third-party SDK initialization until after the React app mounts,
// so initial render is not blocked by Sentry/PostHog network calls.
window.addEventListener('load', () => {
  initSentry();
  if (!staticLanding) initPostHog();
});

// After a new deploy, a browser tab that's already open may try to fetch an
// old lazy-loaded chunk (e.g. Organization-<oldhash>.js) that no longer
// exists on the server. This throws a dynamic-import failure that looks
// like a random crash and can leave the app in a broken, half-reloaded
// state. Detect that specific failure and force one clean reload instead —
// guarded so a real repeated crash doesn't reload-loop forever.
function isStaleChunkError(message: string): boolean {
  const m = message.toLowerCase();
  return (
    m.includes('failed to fetch dynamically imported module') ||
    m.includes('error loading dynamically imported module') ||
    m.includes('importing a module script failed') ||
    (m.includes('failed to fetch') && m.includes('chunk'))
  );
}

function handleStaleChunk(message: string): boolean {
  if (!isStaleChunkError(message)) return false;
  const key = 'poddle_stale_chunk_reload';
  if (sessionStorage.getItem(key)) return false; // already tried once this session, don't loop
  sessionStorage.setItem(key, '1');
  window.location.reload();
  return true;
}

window.addEventListener('error', (event) => {
  const stack = event.error?.stack || event.message || '(no stack)';
  if (handleStaleChunk(event.message || '')) return;
  console.error('[GlobalError] window.onerror:', event.message, '\n', stack);
  logGlobalError('window.onerror', event.message, stack);
});
window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason;
  const msg = reason instanceof Error ? reason.message : String(reason);
  const stack = reason instanceof Error ? reason.stack : '(no stack)';
  if (handleStaleChunk(msg)) return;
  console.error('[GlobalError] unhandledrejection:', msg, '\n', stack);
  logGlobalError('unhandledrejection', msg, stack);
});

const staticLanding = renderPublicLandingFallback();
if (staticLanding) initPublicAnalytics();
if (!staticLanding) {
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </QueryClientProvider>
  </StrictMode>
);

initCapacitor();
}

if (!isNative && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .catch(() => {});
  });
}
