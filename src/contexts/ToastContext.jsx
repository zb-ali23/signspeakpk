import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, AlertTriangle, Info, X } from "lucide-react";
import { afterMotion } from "../utils/motion.js";
import { STRINGS } from "../i18n/strings.js";

const ToastContext = createContext(null);
let nextId = 1;

const icons = { success: CheckCircle2, error: AlertTriangle, warning: AlertTriangle, info: Info };

function Toast({ toast, dismiss, remove }) {
  const ref = useRef(null);
  const { id, message, type, dismissing } = toast;
  const Icon = icons[type] || Info;
  const dismissLabel = STRINGS[document.documentElement.lang]?.Dismiss ?? STRINGS.en.Dismiss;

  useEffect(() => {
    if (!dismissing) return undefined;
    return afterMotion(ref.current, () => remove(id));
  }, [dismissing, id, remove]);

  return (
    <div ref={ref} className={`toast toast-${type}`} data-dismissing={dismissing || undefined}
      aria-hidden={dismissing || undefined} inert={dismissing ? "" : undefined}>
      <Icon size={18} aria-hidden="true" />
      <span>{message}</span>
      <button className="icon-btn" onClick={() => dismiss(id)} aria-label={dismissLabel}><X size={16} aria-hidden="true" /></button>
    </div>
  );
}

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const remove = useCallback((id) => setToasts((t) => t.filter((toast) => toast.id !== id)), []);
  const dismiss = useCallback((id) => setToasts((t) => t.map((toast) => (
    toast.id === id && !toast.dismissing ? { ...toast, dismissing: true } : toast
  ))), []);
  const notify = useCallback((message, type = "info", ms = 4000) => {
    const id = nextId++;
    setToasts((t) => [...t, { id, message, type }]);
    if (ms) setTimeout(() => dismiss(id), ms);
  }, [dismiss]);
  const clearToasts = useCallback(() => setToasts([]), []);
  const value = useMemo(() => ({ notify, clearToasts }), [notify, clearToasts]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-stack" role="status" aria-live="polite">
        {toasts.map((toast) => <Toast key={toast.id} toast={toast} dismiss={dismiss} remove={remove} />)}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
