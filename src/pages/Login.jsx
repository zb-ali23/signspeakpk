import GoogleSignIn from "../components/GoogleSignIn.jsx";
import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowRight, LockKeyhole, Mail } from "lucide-react";
import { TextInput, PasswordInput } from "../components/FormControls.jsx";
import { Alert, Spinner } from "../components/Feedback.jsx";
import { useAuth } from "../contexts/AuthContext.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { validateEmail } from "../utils/validation.js";
import { authService } from "../services/authService.js";
import { safeReturnPath } from "../utils/navigation.js";

export default function Login() {
  const { login, sessionNotice } = useAuth();
  const { t } = useSettings();
  const nav = useNavigate();
  const loc = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    const formElement = e.currentTarget;
    const errs = { email: validateEmail(email), password: password ? null : "required" };
    setErrors(errs);
    setFormError("");
    if (errs.email || errs.password) {
      requestAnimationFrame(() => formElement.querySelector('[aria-invalid="true"]')?.focus());
      return;
    }
    setBusy(true);
    try {
      const user = await login(email, password, remember);
      nav(user.mustChangePassword ? "/app/change-password" : safeReturnPath(loc.state?.from), { replace: true });
    } catch (err) {
      // One general message that does not reveal which field was wrong (SRS FR 02).
      if (err.code === "locked") setFormError(t("locked"));
      else if (err.code === "unauthorized" || err.message === "invalidCredentials") setFormError(t("invalidCredentials"));
      else if (["network", "timeout", "not_configured"].includes(err.code) || err.status >= 500) setFormError(t("signInUnavailable"));
      else setFormError(t(err.message));
    } finally {
      setPassword("");
      setBusy(false);
    }
  };

  return (
    <form className="auth-form login-form stack" onSubmit={submit} noValidate>
      <header>
        <h1>{t("welcomeBack")}</h1>
        <p className="subtitle">{t("signInIntro")}</p>
      </header>
      {sessionNotice === "idle" && <Alert type="info" className="mb">{t("sessionIdle")}</Alert>}
      {formError && <Alert type="error">{formError}</Alert>}
      <GoogleSignIn separator="or sign in with email" />
      <div className="auth-fields">
        <TextInput label={t("email")} type="email" autoComplete="email" leadingIcon={Mail} value={email} onChange={(e) => setEmail(e.target.value)} error={errors.email && t(errors.email)} className="input ltr" placeholder="you@example.com" required />
        <PasswordInput
          label={t("password")} autoComplete="current-password" leadingIcon={LockKeyhole} value={password} placeholder={t("authPasswordPlaceholder")}
          onChange={(e) => setPassword(e.target.value)} error={errors.password && t(errors.password)}
          labelAction={<Link to="/forgot-password">{t("forgotPassword")}</Link>} required
        />
      </div>
      <label className="remember-row">
        <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
        <span>{t("keepSignedIn")}</span>
      </label>
      <button className="btn btn-primary btn-block btn-lg" disabled={busy} aria-busy={busy}>{t("signIn")}{busy ? <Spinner /> : <ArrowRight size={18} className="flip-rtl" aria-hidden="true" />}</button>
      <p className="muted auth-switch">{t("noAccount")} <Link to="/register">{t("register")}</Link></p>
      {authService.devAdmin && (
        <Alert type="warning" title="Development account (DEV MOCK only)">
          <span className="ltr">{authService.devAdmin.email} / {authService.devAdmin.password}</span>. This account exists only in this browser and disappears in a real deployment.
        </Alert>
      )}
    </form>
  );
}
