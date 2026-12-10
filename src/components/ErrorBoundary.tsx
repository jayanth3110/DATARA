import React from 'react';
import { AlertTriangle, RefreshCw, Home } from 'lucide-react';
import { DataraLogo } from './DataraLogo';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  scope?: 'app' | 'view';
  onResetHome?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      message: '',
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const cleanMsg =
      error?.message && error.message.length < 180
        ? error.message
        : 'An unexpected rendering issue interrupted this view.';
    return {
      hasError: true,
      message: cleanMsg,
    };
  }

  componentDidCatch(_error: Error): void {
    // Deliberately suppress raw stack trace emission in UI; recoverable fallback handles retry.
  }

  private handleRetry = () => {
    this.setState({ hasError: false, message: '' });
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isAppLevel = this.props.scope !== 'view';

    return (
      <div
        className={`${
          isAppLevel ? 'min-h-screen bg-[#F7F8FA] p-6' : 'min-h-[360px] rounded-xl border border-slate-200 bg-white p-8'
        } flex items-center justify-center text-slate-900`}
      >
        <div className="max-w-md w-full rounded-xl border border-slate-200 bg-white p-7 text-center space-y-4 shadow-sm">
          <div className="flex justify-center">
            <DataraLogo compact={!isAppLevel} />
          </div>
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-amber-50 text-amber-700 border border-amber-200">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-base font-semibold text-slate-900">
              {isAppLevel ? 'Datara encountered an unexpected display error' : 'This workspace panel needs a refresh'}
            </h2>
            <p className="text-xs leading-relaxed text-slate-600">{this.state.message}</p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={this.handleRetry}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Try Again
            </button>
            {this.props.onResetHome && (
              <button
                type="button"
                onClick={() => {
                  this.handleRetry();
                  this.props.onResetHome?.();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Home className="w-3.5 h-3.5" />
                Return to Dashboard
              </button>
            )}
            {isAppLevel && (
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Reload Page
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
