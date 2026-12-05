import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';

function BootstrapPlaceholder() {
  return (
    <main style={{ display: 'grid', placeItems: 'center', height: '100vh', color: '#e8ecf0' }}>
      <h1>FIRE SHARKER — v0.1</h1>
    </main>
  );
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <BootstrapPlaceholder />
    </StrictMode>,
  );
}
