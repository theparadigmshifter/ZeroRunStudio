import type { ClientRuntimeErrorEntry } from '../types.ts';

const MAX_ERRORS = 25;
const errorBuffer: ClientRuntimeErrorEntry[] = [];
let installed = false;

function pushEntry(entry: Omit<ClientRuntimeErrorEntry, 'id' | 'timestamp'>) {
  const next: ClientRuntimeErrorEntry = {
    id: `err-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    ...entry,
    message: entry.message.slice(0, 320),
    ...(entry.detail ? { detail: entry.detail.slice(0, 480) } : {}),
  };
  errorBuffer.unshift(next);
  if (errorBuffer.length > MAX_ERRORS) {
    errorBuffer.length = MAX_ERRORS;
  }
}

export function installClientErrorCollector(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;

  window.addEventListener('error', (event) => {
    const msg = event.message || 'Uncaught window error';
    // Ignore benign ResizeObserver or disabled HMR WebSocket messages
    if (/ResizeObserver|WebSocket|@vite\/client/i.test(msg)) return;
    pushEntry({
      source: 'window_error',
      message: msg,
      detail: event.filename ? `${event.filename}:${event.lineno ?? 0}` : undefined,
      view: window.location.search || 'overview',
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const msg =
      reason instanceof Error
        ? reason.message
        : typeof reason === 'string'
          ? reason
          : 'Unhandled promise rejection';
    if (/WebSocket|@vite\/client|AbortError/i.test(msg)) return;
    pushEntry({
      source: 'unhandled_rejection',
      message: msg,
      detail: reason instanceof Error && reason.stack ? reason.stack.slice(0, 320) : undefined,
      view: window.location.search || 'overview',
    });
  });
}

export function recordClientApiError(message: string, detail?: string): void {
  pushEntry({
    source: 'api_error',
    message,
    detail,
    view: typeof window !== 'undefined' ? window.location.search || 'overview' : undefined,
  });
}

export function getClientRuntimeErrors(): ClientRuntimeErrorEntry[] {
  return [...errorBuffer];
}

export function clearClientRuntimeErrors(): void {
  errorBuffer.length = 0;
}
