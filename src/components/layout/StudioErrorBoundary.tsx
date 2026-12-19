import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class StudioErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message || 'Render error' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto my-12 max-w-lg rounded-lg border border-red-500/40 bg-[#111827] p-6 text-slate-100">
          <h2 className="text-base font-semibold text-red-300">Studio Panel Recovery</h2>
          <p className="mt-1 text-xs text-slate-400">{this.state.message}</p>
          <button
            type="button"
            onClick={() => {
              try {
                localStorage.removeItem('zerorun_studio_state_mirror_v1');
              } catch {
                // ignore
              }
              window.location.reload();
            }}
            className="mt-4 rounded-md bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500"
          >
            Reset Local Cache & Reload
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
