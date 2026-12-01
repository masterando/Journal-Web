import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { initObsidianScroll } from './utils/obsidianScroll';

initObsidianScroll();

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || 'Unexpected application error' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#09090B] text-[#F4F4F5] flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-3xl bg-[#141417] border border-white/[0.08] p-6 space-y-4">
            <h1 className="text-base font-semibold">Something went wrong</h1>
            <p className="text-xs text-zinc-400 leading-relaxed">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full py-2.5 rounded-2xl bg-[#F4F4F5] text-[#09090B] text-xs font-semibold hover:bg-white cursor-pointer"
            >
              Reload Journal
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
