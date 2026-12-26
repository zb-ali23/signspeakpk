import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, KeyRound, LockKeyhole } from "lucide-react";
import { Alert, PageLoader } from "../components/Feedback.jsx";
import { PasswordInput } from "../components/FormControls.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { useAuth } from "../contexts/AuthContext.jsx";
import { request } from "../services/http.js";
import { validatePassword } from "../utils/validation.js";

export default function ResetPassword() {
  const { loading } = useAuth();
  return loading ? <PageLoader /> : <ResetForm />;
}

function ResetForm() {
  const { t } = useSettings();
  const [token, setToken] = useState(() => window.location.hash.slice(1));
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [completed, setCompleted] = useState(false);

  useEffect(() => {
    window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
  }, []);

  async function submit(event) {
    event.preventDefault();
    setError("");
    const validation = validatePassword(password);
    if (validation) {
      setError(validation);
      return;
    }
    if (password !== confirmation) {
      setError("passwordMismatch");
      return;
    }
    setBusy(true);
    try {
      await request("/auth/reset-password", { method: "POST", body: { token, newPassword: password } });
      setToken("");
      setPassword("");
      setConfirmation("");
      setCompleted(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="stack support-form">
    <header><span className="support-icon"><KeyRound size={22} aria-hidden="true" /></span><h1>{t("Reset password")}</h1></header>
    {completed ? <Alert type="success">{t("Password updated. Sign in with your new password.")}</Alert> :
      !/^[A-Za-z0-9_-]{43}$/.test(token) ? <Alert type="error">{t("Open the link from your password reset email.")}</Alert> :
        <form className="stack" onSubmit={submit}>
          <p>{t("Use 15 to 128 characters. A long passphrase works well.")}</p>
          {error && <Alert type="error">{t(error)}</Alert>}
          <PasswordInput label={t("newPassword")} autoComplete="new-password" leadingIcon={LockKeyhole} required
            value={password} onChange={e => setPassword(e.target.value)} />
          <PasswordInput label={t("confirmPassword")} autoComplete="new-password" leadingIcon={LockKeyhole} required
            value={confirmation} onChange={e => setConfirmation(e.target.value)} />
          <button className="btn btn-primary" disabled={busy}>{t("Set new password")}</button>
        </form>}
    <Link to="/login" className="btn btn-secondary btn-block"><ArrowLeft size={16} className="flip-rtl" aria-hidden="true" />{t("Back to sign in")}</Link>
  </div>;
}
