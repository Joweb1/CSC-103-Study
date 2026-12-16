import React from 'react';
import { clearAppCachesAndReload } from '../lib/browserCompat';

interface AppErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  AppErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: unknown): AppErrorBoundaryState {
    const msg =
      error instanceof Error
        ? error.message
        : typeof error === 'string'
          ? error
          : 'Unexpected application error';
    return { hasError: true, errorMessage: msg };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error('CSC 103 Study ErrorBoundary caught an error:', error, info);
  }

  handleRetry = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  handleReload = (): void => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  handleClearAndReload = (): void => {
    void clearAppCachesAndReload();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        role="alert"
        style={{
          minHeight: '100vh',
          backgroundColor: '#0E0E14',
          color: '#F4F4F8',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
          fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: '460px',
            backgroundColor: '#171721',
            border: '1px solid rgba(255,255,255,0.12)',
            borderRadius: '20px',
            padding: '28px 24px',
            textAlign: 'center',
          }}
        >
          <div
            style={{
              width: '52px',
              height: '52px',
              margin: '0 auto 16px',
              borderRadius: '14px',
              backgroundColor: 'rgba(124,92,255,0.18)',
              color: '#A78BFA',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '22px',
              fontWeight: 800,
            }}
          >
            !
          </div>
          <h1 style={{ fontSize: '20px', fontWeight: 800, margin: '0 0 8px' }}>
            CSC 103 Study ran into a hiccup
          </h1>
          <p style={{ fontSize: '14px', lineHeight: 1.5, color: '#B4B4C7', margin: '0 0 18px' }}>
            Something unexpected prevented this screen from rendering. Your saved offline study decks are safe.
          </p>
          {this.state.errorMessage && (
            <p
              style={{
                fontSize: '12px',
                color: '#FCA5A5',
                backgroundColor: 'rgba(239,68,68,0.12)',
                border: '1px solid rgba(239,68,68,0.28)',
                borderRadius: '10px',
                padding: '10px 12px',
                margin: '0 0 20px',
                wordBreak: 'break-word',
              }}
            >
              {this.state.errorMessage}
            </p>
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <button
              type="button"
              onClick={this.handleRetry}
              style={{
                width: '100%',
                minHeight: '46px',
                borderRadius: '12px',
                border: 'none',
                backgroundColor: '#7C5CFF',
                color: '#FFFFFF',
                fontSize: '14px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Try Again
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              style={{
                width: '100%',
                minHeight: '44px',
                borderRadius: '12px',
                border: '1px solid rgba(255,255,255,0.16)',
                backgroundColor: 'rgba(255,255,255,0.06)',
                color: '#F4F4F8',
                fontSize: '13px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Reload Page
            </button>
            <button
              type="button"
              onClick={this.handleClearAndReload}
              style={{
                width: '100%',
                minHeight: '40px',
                borderRadius: '12px',
                border: 'none',
                backgroundColor: 'transparent',
                color: '#9CA3AF',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
                textDecoration: 'underline',
              }}
            >
              Clear App Cache &amp; Reload
            </button>
          </div>
        </div>
      </div>
    );
  }
}
