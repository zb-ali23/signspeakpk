import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, LockKeyhole, Mail } from "lucide-react";
import { Alert } from "../components/Feedback.jsx";
import { PasswordInput } from "../components/FormControls.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { request } from "../services/http.js";

export default function VerifyEmail() {
  const { t } = useSettings();
  const [token, setToken] = useState(() => window.location.hash.slice(1));
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [completed, setCompleted] = useState(false);

  useEffect(() => {
    if (window.location.hash) {
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    }
  }, []);

  async function submit(event) {
    event.preventDefault();
    setError("");
    setBusy(true);
    try {
      await request("/auth/verify-email", { method: "POST", body: { token, password } });
      setPassword("");
      setToken("");
      setCompleted(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const validLink = /^[A-Za-z0-9_-]{43}$/.test(token);
  return <div className="stack support-form">
    <header><span className="support-icon"><Mail size={22} aria-hidden="true" /></span><h1>{t("Verify your email")}</h1></header>
    {completed && <Alert type="success">{t("Email verified. Please sign in.")}</Alert>}
    {!completed && !validLink && <Alert type="error">{t("Open the link from your verification email.")}</Alert>}
    {!completed && validLink && <form className="stack" onSubmit={submit}>
      <p>{t("Enter the password you chose during registration.")}</p>
      {error && <Alert type="error">{t(error)}</Alert>}
      <PasswordInput label={t("password")} autoComplete="current-password" leadingIcon={LockKeyhole} required
        value={password} onChange={(event) => setPassword(event.target.value)} />
      <button className="btn btn-primary" disabled={busy} aria-busy={busy}>{t("Verify email")}</button>
    </form>}
    <Link to="/login" className="btn btn-secondary btn-block"><ArrowLeft size={16} className="flip-rtl" aria-hidden="true" />{t("Back to sign in")}</Link>
  </div>;
}
