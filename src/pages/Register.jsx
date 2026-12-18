import GoogleSignIn from "../components/GoogleSignIn.jsx";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { UserPlus } from "lucide-react";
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
  const [form, setForm] = useState({ name: "", email: "", password: "", confirm: "", profile: "" });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const strength = passwordStrength(form.password);

  const submit = async (e) => {
    e.preventDefault();
    const errs = {
      name: validateName(form.name),
      email: validateEmail(form.email),
      password: validatePassword(form.password),
      confirm: form.confirm !== form.password ? "passwordMismatch" : null,
      profile: form.profile ? null : "required",
    };
    setErrors(errs);
    setFormError("");
    if (Object.values(errs).some(Boolean)) return;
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

  const profiles = [
    { value: "deaf", title: t("profileDeaf"), hint: t("profileDeafHint") },
    { value: "hearing", title: t("profileHearing"), hint: t("profileHearingHint") },
  ];

  return (
    <>
    <form onSubmit={submit} noValidate>
      <h2>{t("register")}</h2>
      <p className="muted">{t("Create your SignSpeakPK account. New accounts have the standard user role.")}</p>
      {formError && <Alert type="error">{formError}</Alert>}
      <div style={{ marginTop: 16 }}>
        <TextInput label={t("fullName")} autoComplete="name" value={form.name} onChange={set("name")} error={errors.name && t(errors.name)} />
        <TextInput label={t("email")} type="email" autoComplete="email" value={form.email} onChange={set("email")} error={errors.email && t(errors.email)} className="input ltr" />
        <PasswordInput label={t("password")} autoComplete="new-password" value={form.password} onChange={set("password")} error={errors.password && t(errors.password)} hint={t("At least 8 characters with letters and a number. The final policy is set by the server.")} />
        {form.password && (
          <div style={{ marginTop: -6, marginBottom: 14 }} aria-live="polite">
            <div className="meter"><span style={{ width: `${(strength / 4) * 100}%`, background: strength < 2 ? "var(--red)" : strength < 3 ? "var(--amber)" : "var(--green)" }} /></div>
            <small>Strength: {["Very weak", "Weak", "Fair", "Good", "Strong"][strength]}</small>
          </div>
        )}
        <PasswordInput label={t("confirmPassword")} autoComplete="new-password" value={form.confirm} onChange={set("confirm")} error={errors.confirm && t(errors.confirm)} />
        <fieldset style={{ border: 0, padding: 0, margin: "0 0 14px" }}>
          <legend className="label" style={{ marginBottom: 8 }}>{t("communicationProfile")}</legend>
          <div className="choice-grid">
            {profiles.map((p) => (
              <label key={p.value} className={`choice${form.profile === p.value ? " selected" : ""}`}>
                <input type="radio" name="profile" value={p.value} checked={form.profile === p.value} onChange={set("profile")} />
                <span><strong style={{ display: "block" }}>{p.title}</strong><small>{p.hint}</small></span>
              </label>
            ))}
          </div>
          {errors.profile && <span className="field-error" role="alert">{t("required")}</span>}
          <small className="muted" style={{ display: "block", marginTop: 6 }}>{t("profileNote")}</small>
        </fieldset>
      </div>
      <button className="btn btn-primary btn-block btn-lg" disabled={busy}>{busy ? <Spinner /> : <UserPlus size={18} />}{t("register")}</button>
      <p className="muted" style={{ marginTop: 18, textAlign: "center" }}>{t("haveAccount")} <Link to="/login">{t("signIn")}</Link></p>
    </form>
    <GoogleSignIn />
    </>
  );
}
