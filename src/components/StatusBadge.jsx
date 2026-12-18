// Shows how a feature works today: in the browser, through the backend, through the AI model, or deferred.
import { useSettings } from "../contexts/SettingsContext.jsx";

const MAP = {
  working: { cls: "badge-green", key: "available" },
  browser: { cls: "badge-blue", key: "browserFeature" },
  backend: { cls: "badge-amber", key: "needsBackend" },
  model: { cls: "badge-amber", key: "needsModel" },
  deferred: { cls: "badge-gray", key: "deferred" },
};

export function AvailabilityBadge({ kind }) {
  const { t } = useSettings();
  const m = MAP[kind] || MAP.backend;
  return <span className={`badge ${m.cls}`}><span className="dot" aria-hidden="true" />{t(m.key)}</span>;
}

export function StateBadge({ tone = "gray", children }) {
  return <span className={`badge badge-${tone}`}><span className="dot" aria-hidden="true" />{children}</span>;
}
