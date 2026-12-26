import { useRef, useState } from "react";
import { Alert } from "./Feedback.jsx";
import Modal from "./Modal.jsx";
import { useAuth } from "../contexts/AuthContext.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { authService } from "../services/authService.js";
import { formatDateTime } from "../utils/format.js";

const signInMethods = { password: "Password sign-in", google: "Google sign-in", temporary: "Temporary password" };

export default function SessionSecurity() {
  const { settings, t } = useSettings();
  const { logout } = useAuth();
  const [activity, setActivity] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [action, setAction] = useState(null);
  const [busy, setBusy] = useState(false);
  const summary = useRef(null);

  function date(value) {
    return <time dateTime={value}>{formatDateTime(value, settings.uiLanguage)}</time>;
  }

  async function load() {
    setLoading(true);
    setError("");
    try {
      setActivity(await authService.sessionActivity());
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function confirm() {
    setBusy(true);
    setError("");
    let removed = false;
    try {
      if (action.all) {
        await logout("", { all: true });
      } else {
        await authService.revokeSession(action.deviceId);
        removed = true;
        await load();
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
      setAction(null);
      if (removed) requestAnimationFrame(() => summary.current?.focus());
    }
  }

  const title = action?.all ? "Sign out of all devices" : "Sign out this device";

  return <details className="card" onToggle={(event) => { if (event.currentTarget.open && !loading) void load(); }}>
    <summary ref={summary}><strong>{t("Sign-in activity")}</strong></summary>
    <div className="stack" style={{ marginBlockStart: 14 }}>
      {loading && <p role="status">{t("Loading sign-in activity…")}</p>}
      {error && <Alert type="error">{t(error)}</Alert>}
      {!loading && !activity && error && <button type="button" className="btn btn-secondary" onClick={load}>{t("Retry")}</button>}
      {activity && <>
        <div className="row-between">
          <h2>{t("Active devices")}</h2>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setAction({ all: true })}>
            {t("Sign out of all devices")}
          </button>
        </div>
        <ul className="status-list">
          {activity.devices.map((device) => <li key={device.id}>
            <div>
              <strong>{t(device.browser || "Unknown browser")}</strong>{" "}
              {device.current && <span className="badge badge-blue">{t("This device")}</span>}
              <div className="muted">{t("Last active")} {date(device.lastSeen)}</div>
            </div>
            {!device.current && <button type="button" className="btn btn-secondary" disabled={loading || busy}
              onClick={() => setAction({ deviceId: device.id })}>{t("Sign out this device")}</button>}
          </li>)}
        </ul>
        {activity.hasMore && <p className="muted">{t("Showing the most recently active devices.")}</p>}
        <h2>{t("Recent sign-ins")}</h2>
        {activity.loginHistory.length ? <ul className="status-list">
          {activity.loginHistory.map((entry, index) => <li key={`${entry.signedInAt}-${index}`}>
            <span>{t(signInMethods[entry.method] || "Sign-in")}{entry.browser && ` · ${entry.browser}`}</span>
            {date(entry.signedInAt)}
          </li>)}
        </ul> : <p className="muted">{t("No recent sign-ins recorded.")}</p>}
      </>}
    </div>
    <Modal open={Boolean(action)} title={t(title)} onClose={() => { if (!busy) setAction(null); }} actions={<>
      <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => setAction(null)}>{t("cancel")}</button>
      <button type="button" className="btn btn-danger" disabled={busy} onClick={confirm}>{t(title)}</button>
    </>}>
      <p>{t(action?.all ? "You will need to sign in again on every device, including this one."
        : "This device will need to sign in again.")}</p>
    </Modal>
  </details>;
}
