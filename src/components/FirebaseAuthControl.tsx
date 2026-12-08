import React from 'react';
import type { User } from 'firebase/auth';
import { Cloud, CloudOff, LogIn, LogOut, RefreshCw } from 'lucide-react';

interface FirebaseAuthControlProps {
  user: User | null;
  authReady: boolean;
  syncing: boolean;
  authError: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onManualSync: () => void;
  onDismissError: () => void;
}

export const FirebaseAuthControl: React.FC<FirebaseAuthControlProps> = ({
  user,
  authReady,
  syncing,
  authError,
  onSignIn,
  onSignOut,
  onManualSync,
  onDismissError,
}) => {
  if (!authReady) {
    return (
      <div className="h-8 w-28 animate-pulse rounded-md border border-slate-800 bg-[#111827]" />
    );
  }

  return (
    <div className="relative flex items-center gap-2">
      {user ? (
        <>
          <div className="hidden items-center gap-2 rounded-md border border-slate-800 bg-[#111827] px-2.5 py-1 sm:flex">
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.displayName || 'Creator'}
                referrerPolicy="no-referrer"
                className="h-4 w-4 rounded-sm object-cover"
              />
            ) : (
              <Cloud className="h-3.5 w-3.5 text-emerald-400" />
            )}
            <span className="max-w-[120px] truncate text-xs font-medium text-slate-200">
              {user.displayName || user.email || 'Cloud Account'}
            </span>
            <span className="font-mono text-[10px] text-emerald-400">
              {syncing ? 'Syncing' : 'Cloud'}
            </span>
          </div>
          <button
            type="button"
            onClick={onManualSync}
            disabled={syncing}
            title="Sync cloud workspace now"
            className="inline-flex items-center gap-1 rounded-md border border-slate-800 bg-[#111827] px-2 py-1.5 text-xs text-slate-300 transition-colors hover:border-emerald-500/40 hover:text-emerald-300 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin text-emerald-400' : ''}`} />
          </button>
          <button
            type="button"
            onClick={onSignOut}
            title="Sign out of Google account"
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-800 bg-[#111827] px-2.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-slate-600 hover:text-white whitespace-nowrap"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden md:inline">Sign Out</span>
          </button>
        </>
      ) : (
        <button
          type="button"
          onClick={onSignIn}
          className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-[#111827] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-emerald-500/50 hover:text-emerald-300 whitespace-nowrap"
        >
          <LogIn className="h-3.5 w-3.5 text-emerald-400" />
          <span>Sign in with Google</span>
        </button>
      )}

      {authError && (
        <div className="fixed right-4 top-16 z-50 flex max-w-sm items-start gap-2 rounded-md border border-amber-500/40 bg-[#111827] px-3 py-2.5 text-xs text-amber-200 shadow-lg">
          <CloudOff className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
          <p className="flex-1 leading-relaxed">{authError}</p>
          <button
            type="button"
            onClick={onDismissError}
            className="text-slate-400 hover:text-white"
            aria-label="Dismiss auth error"
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
};
