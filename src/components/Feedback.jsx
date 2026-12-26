import { useSettings } from "../contexts/SettingsContext.jsx";
// Loading indicators and messages shared by every page.
import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";

export function Spinner({ label }) {
  const { t } = useSettings();
  return <span className="spinner" role="status" aria-label={label || t("loading")} />;
}

export function PageLoader({ label, records = false }) {
  const { t } = useSettings();
  if (records) return (
    <div className="records-loader" role="status">
      <span>{label || t("loading")}</span>
      <div className="skeleton-rows" aria-hidden="true"><i /><i /><i /></div>
    </div>
  );
  return <div className="page-loader" role="status"><div className="row"><span className="spinner" aria-hidden="true" /> <span>{label || t("loading")}</span></div></div>;
}

const ICONS = { info: Info, warning: AlertTriangle, error: XCircle, success: CheckCircle2 };

export function Alert({ type = "info", title, children, action, className = "" }) {
  const I = ICONS[type] || Info;
  return (
    <div className={`alert alert-${type} ${className}`} role={type === "error" ? "alert" : "status"}>
      <I size={18} aria-hidden="true" />
      <div className="alert-content">
        {title && <div className="alert-title">{title}</div>}
        {children && <div>{children}</div>}
      </div>
      {action && <div className="alert-action">{action}</div>}
    </div>
  );
}

export function ErrorMessage({ error, onRetry, title = "Something went wrong" }) {
  const { t } = useSettings();
  if (!error) return null;
  const text = typeof error === "string" ? error : error.message || "An unexpected error occurred.";
  return <Alert type="error" title={t(title)} action={onRetry && <button className="btn btn-secondary btn-sm" onClick={onRetry}>{t("retry")}</button>}>{t(text)}</Alert>;
}

export function EmptyState({ icon: Icon, title, children, action }) {
  return (
    <div className="empty">
      {Icon && <Icon size={40} aria-hidden="true" />}
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}
