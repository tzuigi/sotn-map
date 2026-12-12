import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AlertTriangle, CheckCircle2, Crosshair, Info, X } from 'lucide-react';

export type ToastKind = 'success' | 'error' | 'info' | 'locate';

interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
}

interface ToastApi {
  push: (message: string, kind?: ToastKind) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error('useToast() must be used inside <ToastProvider>.');
  return api;
}

const ICONS = {
  success: CheckCircle2,
  error: AlertTriangle,
  info: Info,
  locate: Crosshair,
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const push = useCallback(
    (message: string, kind: ToastKind = 'info') => {
      setToasts((prev) => {
        if (prev.some((t) => t.message === message && t.kind === kind)) return prev;
        const id = nextId.current++;
        window.setTimeout(() => dismiss(id), kind === 'error' ? 7000 : 4200);
        return [...prev.slice(-3), { id, kind, message }];
      });
    },
    [dismiss]
  );

  const api = useMemo(() => ({ push }), [push]);

  const locateToasts = toasts.filter((t) => t.kind === 'locate');
  const otherToasts = toasts.filter((t) => t.kind !== 'locate');

  return (
    <ToastContext.Provider value={api}>
      {children}
      {locateToasts.length > 0 && (
        <div className="toast-stack-locate" role="status" aria-live="polite">
          {locateToasts.map((toast) => {
            const Icon = ICONS[toast.kind];
            const [title, ...rest] = toast.message.split('\n');
            return (
              <div key={toast.id} className="toast toast-locate">
                <Icon size={18} className="toast-icon" />
                <span className="toast-locate-text">
                  <span className="toast-locate-title">{title}</span>
                  {rest.join('\n') && (
                    <span className="toast-locate-sub" title={rest.join('\n')}>
                      {rest.join('\n')}
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  className="sheet-close"
                  aria-label="Dismiss notification"
                  onClick={() => dismiss(toast.id)}
                >
                  <X size={20} />
                </button>
              </div>
            );
          })}
        </div>
      )}
      <div className="toast-stack" role="status" aria-live="polite">
        {otherToasts.map((toast) => {
          const Icon = ICONS[toast.kind];
          return (
            <div key={toast.id} className={`toast toast-${toast.kind}`}>
              <Icon size={18} className="toast-icon" />
              <span className="toast-message">{toast.message}</span>
              <button
                type="button"
                className="toast-close"
                aria-label="Dismiss notification"
                onClick={() => dismiss(toast.id)}
              >
                <X size={16} />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
