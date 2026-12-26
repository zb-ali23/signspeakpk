// Change password (SRS FR 39). Also used after an administrator issues a temporary password,
// in which case the user must set a new password before using the application.
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, KeyRound, LockKeyhole } from "lucide-react";
import { PasswordInput } from "../components/FormControls.jsx";
import { Alert, Spinner } from "../components/Feedback.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { useAuth } from "../contexts/AuthContext.jsx";
import { useToast } from "../contexts/ToastContext.jsx";
import { authService } from "../services/authService.js";
import { validatePassword, passwordStrength } from "../utils/validation.js";

export default function ChangePassword() {
  const { t } = useSettings();
  const { user, updateUser } = useAuth();
  const { notify } = useToast();
  const navigate = useNavigate();
  const [form, setForm] = useState({ current: "", next: "", confirm: "" });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const forced = Boolean(user?.mustChangePassword);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const strength = passwordStrength(form.next);

  const submit = async (e) => {
    e.preventDefault();
    const formElement = e.currentTarget;
    const errs = {};
    if (!form.current) errs.current = "required";
    const p = validatePassword(form.next); if (p) errs.next = p;
    if (!errs.next && form.next === form.current) errs.next = "samePassword";
    if (form.confirm !== form.next) errs.confirm = "passwordMismatch";
    setErrors(errs);
    if (Object.keys(errs).length) {
      requestAnimationFrame(() => formElement.querySelector('[aria-invalid="true"]')?.focus());
      return;
    }
    setBusy(true); setFailure("");
    try {
      await authService.changePassword(form.current, form.next);
      updateUser({ mustChangePassword: false });
      notify(t("Password changed."), "success");
      navigate("/app", { replace: true });
    } catch (ex) {
      setFailure(ex.message === "Invalid current password." || ex.message === "invalidCredentials" ? t("The current password is not correct.") : ex.code === "network" || ex.code === "not_configured" ? t("The server could not be reached. Your password was not changed.") : t(ex.message));
    } finally { setBusy(false); }
  };

  const msg = (k) => (k === "samePassword" ? t("Choose a password different from the current one.") : k ? t(k) : undefined);

  return (
    <div className="stack" style={{ gap: 20, maxWidth: 560 }}>
      <div className="page-head"><div><h1>{t("changePassword")}</h1><p>{t("Use 15 to 128 characters. A long passphrase works well.")}</p></div></div>
      {forced && <Alert type="warning" title={t("Set a new password")}>{t("Your administrator issued a temporary password. Choose a new password to continue using SignSpeakPK.")}</Alert>}
      {failure && <Alert type="error">{failure}</Alert>}
      <form className="card" onSubmit={submit} noValidate>
        <PasswordInput label={t(forced ? "Temporary password" : "currentPassword")} leadingIcon={LockKeyhole} autoComplete="current-password" value={form.current} onChange={set("current")} error={msg(errors.current)} />
        <PasswordInput label={t("newPassword")} leadingIcon={LockKeyhole} autoComplete="new-password" value={form.next} onChange={set("next")} error={msg(errors.next)} />
        {form.next && <div className="meter" style={{ margin: "-6px 0 14px" }} aria-label={`${t("Password strength")} ${strength}/4`}><span style={{ width: `${(strength / 4) * 100}%`, background: strength < 2 ? "var(--red)" : strength < 3 ? "var(--amber)" : "var(--green)" }} /></div>}
        <PasswordInput label={t("confirmPassword")} leadingIcon={LockKeyhole} autoComplete="new-password" value={form.confirm} onChange={set("confirm")} error={msg(errors.confirm)} />
        <div className="row-between">
          {!forced && <Link to="/app/profile" className="btn btn-secondary"><ArrowLeft size={16} className="flip-rtl" aria-hidden="true" />{t("profile")}</Link>}
          <button className="btn btn-primary" disabled={busy}>{busy ? <Spinner /> : <KeyRound size={18} aria-hidden="true" />}{t("changePassword")}</button>
        </div>
      </form>
    </div>
  );
}
