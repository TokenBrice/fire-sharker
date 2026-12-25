import { Component, StrictMode, type ErrorInfo, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './App';

interface ErrorBoundaryState {
  readonly error: Error | null;
}

class RootErrorBoundary extends Component<{ readonly children: ReactNode }, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[Fire Sharker] Uncaught UI error:', error, info.componentStack);
  }

  private readonly handleReload = (): void => {
    window.location.reload();
  };

  private readonly handleRetry = (): void => {
    this.setState({ error: null });
  };

  override render(): ReactNode {
    const { error } = this.state;
    if (error === null) return this.props.children;
    return (
      <main
        role="alert"
        style={{
          minHeight: '100dvh',
          display: 'grid',
          placeItems: 'center',
          padding: '24px',
          background: '#0b0d1a',
          color: '#eef4ff',
          fontFamily: 'monospace',
        }}
      >
        <section
          style={{
            maxWidth: '480px',
            width: '100%',
            padding: '20px 24px',
            background: '#141a29',
            border: '2px solid #d4a84b',
            boxShadow: '0 8px 28px rgba(0, 0, 0, 0.6)',
          }}
        >
          <h1 style={{ margin: '0 0 8px', fontSize: '18px', letterSpacing: '0.08em', color: '#ffd652' }}>
            DISPLAY FAULT — RECOVERY
          </h1>
          <p style={{ margin: '0 0 12px', fontSize: '14px', lineHeight: 1.45, color: '#c8d4e3' }}>
            Fire Sharker hit an unexpected interface error. Your saved profile and checkpoints are intact.
          </p>
          <pre
            style={{
              margin: '0 0 16px',
              padding: '8px 10px',
              background: '#0a0e18',
              border: '1px solid #303d52',
              color: '#ff9688',
              fontSize: '12px',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              maxHeight: '120px',
              overflow: 'auto',
            }}
          >
            {error.message || 'Unknown error'}
          </pre>
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={this.handleReload}
              style={{
                padding: '10px 16px',
                border: '2px solid #ffd652',
                background: '#2a2210',
                color: '#fff6d4',
                fontFamily: 'inherit',
                fontWeight: 700,
                letterSpacing: '0.06em',
                cursor: 'pointer',
              }}
            >
              RELOAD GAME
            </button>
            <button
              type="button"
              onClick={this.handleRetry}
              style={{
                padding: '10px 16px',
                border: '2px solid #566880',
                background: '#182130',
                color: '#dce6f2',
                fontFamily: 'inherit',
                fontWeight: 700,
                letterSpacing: '0.06em',
                cursor: 'pointer',
              }}
            >
              TRY AGAIN
            </button>
          </div>
        </section>
      </main>
    );
  }
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <RootErrorBoundary>
        <App />
      </RootErrorBoundary>
    </StrictMode>,
  );
}
