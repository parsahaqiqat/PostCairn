import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import '@postcairn/theme.css';
import './app.css';
import { App } from './App';
import { LiveApp } from './LiveApp';

const AuthPortal = lazy(() => import('./AuthPortal'));
const portal = /^\/(login|device)\/?$/.test(window.location.pathname);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {portal ? <Suspense fallback={<p role="status">Opening PostCairn…</p>}><AuthPortal /></Suspense>
      : import.meta.env.VITE_POSTCAIRN_MODE === 'live' ? <LiveApp /> : <App />}
  </StrictMode>,
);
