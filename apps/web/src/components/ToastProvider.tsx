import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';

export interface ToastOptions {
  message: string;
  undoLabel?: string;
  onUndo?: () => Promise<void> | void;
}

interface ActiveToast extends ToastOptions {
  id: number;
}

interface ToastContextValue {
  showToast: (options: ToastOptions) => void;
  dismissToast: () => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toast, setToast] = useState<ActiveToast | null>(null);
  const [undoBusy, setUndoBusy] = useState(false);
  const timerRef = useRef<number | null>(null);
  const nextIdRef = useRef(1);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const dismissToast = useCallback(() => {
    clearTimer();
    setToast(null);
    setUndoBusy(false);
  }, [clearTimer]);

  const showToast = useCallback(
    (options: ToastOptions) => {
      clearTimer();
      const id = nextIdRef.current++;
      setUndoBusy(false);
      setToast({ ...options, id });
      timerRef.current = window.setTimeout(() => {
        setToast((current) => (current?.id === id ? null : current));
      }, 8000);
    },
    [clearTimer],
  );

  useEffect(() => clearTimer, [clearTimer]);

  const handleUndo = async () => {
    if (!toast?.onUndo || undoBusy) {
      return;
    }
    setUndoBusy(true);
    clearTimer();
    try {
      await toast.onUndo();
      setToast({ id: nextIdRef.current++, message: 'Entry undone' });
      timerRef.current = window.setTimeout(() => {
        setToast(null);
      }, 3000);
    } finally {
      setUndoBusy(false);
    }
  };

  return (
    <ToastContext.Provider value={{ showToast, dismissToast }}>
      {children}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          data-testid="toast-banner"
          className="fixed right-6 bottom-6 z-50 flex items-center gap-4 rounded-xl border px-4 py-3 text-sm shadow-md"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-strong)',
            color: 'var(--text-primary)',
          }}
        >
          <span>{toast.message}</span>
          {toast.onUndo && (
            <button
              type="button"
              data-testid="toast-undo-button"
              disabled={undoBusy}
              onClick={() => void handleUndo()}
              className="font-semibold underline underline-offset-2 transition-opacity hover:opacity-80 disabled:opacity-50"
              style={{ color: 'var(--accent-primary)' }}
            >
              {undoBusy ? 'Undoing…' : (toast.undoLabel ?? 'Undo')}
            </button>
          )}
          <button
            type="button"
            aria-label="Dismiss notification"
            onClick={dismissToast}
            className="rounded p-0.5 transition-opacity hover:opacity-75"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return ctx;
}
