import CommunicationProfile from "../components/CommunicationProfile.jsx";
import GoogleSignIn from "../components/GoogleSignIn.jsx";
import { useId, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, LockKeyhole, Mail, UserRound } from "lucide-react";
import { TextInput, PasswordInput } from "../components/FormControls.jsx";
import { Alert, Spinner } from "../components/Feedback.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { useToast } from "../contexts/ToastContext.jsx";
import { authService } from "../services/authService.js";
import { validateEmail, validateName, validatePassword, passwordStrength } from "../utils/validation.js";

export default function Register() {
  const { t } = useSettings();
  const { notify } = useToast();
  const nav = useNavigate();
  const passwordHintId = useId();
  const [form, setForm] = useState({ name: "", email: "", password: "", confirm: "", profile: "" });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const strength = passwordStrength(form.password);

  const submit = async (e) => {
    e.preventDefault();
    const formElement = e.currentTarget;
    const errs = {
      name: validateName(form.name),
      email: validateEmail(form.email),
      password: validatePassword(form.password),
      confirm: form.confirm !== form.password ? "passwordMismatch" : null,
      profile: form.profile ? null : "required",
    };
    setErrors(errs);
    setFormError("");
    if (Object.values(errs).some(Boolean)) {
      requestAnimationFrame(() => formElement.querySelector('[aria-invalid="true"]')?.focus());
      return;
    }
    setBusy(true);
    try {
      await authService.register(form);
      notify(t("Account created. Please sign in."), "success");
      nav("/login", { replace: true });
    } catch (err) {
      if (err.message === "emailUsed" || err.status === 409) setErrors((x) => ({ ...x, email: "emailUsed" }));
      else setFormError(t(err.message));
    } finally { setBusy(false); }
  };

  return (
    <form className="auth-form register-form stack" onSubmit={submit} noValidate>
      <header>
        <h1>{t("register")}</h1>
        <p className="subtitle">{t("Get started with SignSpeakPK.")}</p>
      </header>
      {formError && <Alert type="error">{formError}</Alert>}
      <GoogleSignIn separator="or sign up with email" />
      <div className="auth-fields">
        <TextInput label={t("fullName")} autoComplete="name" leadingIcon={UserRound} placeholder={t("Enter your full name")} value={form.name} onChange={set("name")} error={errors.name && t(errors.name)} />
        <TextInput label={t("email")} type="email" autoComplete="email" leadingIcon={Mail} placeholder="you@example.com" value={form.email} onChange={set("email")} error={errors.email && t(errors.email)} className="input ltr" />
        <div className="register-passwords">
          <div className="register-password-fields">
            <PasswordInput label={t("password")} autoComplete="new-password" leadingIcon={LockKeyhole} placeholder={t("Create password")}
              value={form.password} onChange={set("password")} error={errors.password && t(errors.password)} hintId={passwordHintId} />
            <PasswordInput label={t("confirmPassword")} autoComplete="new-password" leadingIcon={LockKeyhole} placeholder={t("Repeat password")}
              value={form.confirm} onChange={set("confirm")} error={errors.confirm && t(errors.confirm)} />
          </div>
          <p className="field-hint" id={passwordHintId}>{t("Use at least 8 characters with letters and a number.")}</p>
          {form.password && (
            <div className="register-strength" aria-live="polite">
              <div className="meter"><span style={{ width: `${(strength / 4) * 100}%`, background: strength < 2 ? "var(--red)" : strength < 3 ? "var(--amber)" : "var(--green)" }} /></div>
              <small>{t("Password strength")}: {t(["Very weak", "Weak", "Fair", "Good", "Strong"][strength])}</small>
            </div>
          )}
        </div>
      </div>
      <CommunicationProfile value={form.profile} onChange={(profile) => setForm((current) => ({ ...current, profile }))} error={errors.profile} compact />
      <button className="btn btn-primary btn-block btn-lg" disabled={busy} aria-busy={busy}>{t("register")}{busy ? <Spinner /> : <ArrowRight size={18} className="flip-rtl" aria-hidden="true" />}</button>
      <p className="muted auth-switch">{t("haveAccount")} <Link to="/login">{t("signIn")}</Link></p>
    </form>
  );
}
