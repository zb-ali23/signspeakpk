import GoogleSignIn from "../components/GoogleSignIn.jsx";
import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { LogIn } from "lucide-react";
import { TextInput, PasswordInput } from "../components/FormControls.jsx";
import { Alert, Spinner } from "../components/Feedback.jsx";
import { useAuth } from "../contexts/AuthContext.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { validateEmail } from "../utils/validation.js";
import { authService } from "../services/authService.js";

export default function Login() {
  const { login, sessionNotice } = useAuth();
  const { t } = useSettings();
  const nav = useNavigate();
  const loc = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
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
      const user = await login(email, password);
      nav(user.mustChangePassword ? "/app/change-password" : loc.state?.from || "/app", { replace: true });
    } catch (err) {
      // One general message that does not reveal which field was wrong (SRS FR 02).
      setFormError(err.code === "locked" ? t("locked") : err.code === "unauthorized" || err.message === "invalidCredentials" ? t("invalidCredentials") : t(err.message));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="auth-form stack" onSubmit={submit} noValidate>
      <h1>{t("signIn")}</h1>
      <p className="muted">{t("signInIntro")}</p>
      {sessionNotice === "idle" && <Alert type="info" className="mb">{t("sessionIdle")}</Alert>}
      {formError && <Alert type="error">{formError}</Alert>}
      <GoogleSignIn />
      <div className="auth-fields">
        <TextInput label={t("email")} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={errors.email && t(errors.email)} className="input ltr" />
        <PasswordInput label={t("password")} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} error={errors.password && t(errors.password)} />
      </div>
      <div className="auth-recovery">
        <Link to="/forgot-password">{t("forgotPassword")}</Link>
      </div>
      <button className="btn btn-primary btn-block btn-lg" disabled={busy}>{busy ? <Spinner /> : <LogIn size={18} />}{t("signIn")}</button>
      <p className="muted auth-switch">{t("noAccount")} <Link to="/register">{t("register")}</Link></p>
      {authService.devAdmin && (
        <Alert type="warning" title="Development account (DEV MOCK only)">
          <span className="ltr">{authService.devAdmin.email} / {authService.devAdmin.password}</span>. This account exists only in this browser and disappears in a real deployment.
        </Alert>
      )}
    </form>
  );
}
