import { useId, useLayoutEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ShieldCheck } from "lucide-react";
import { Alert } from "../components/Feedback.jsx";
import { PasswordInput, TextInput } from "../components/FormControls.jsx";
import { useAuth } from "../contexts/AuthContext.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { authService } from "../services/authService.js";

export default function TwoFactor() {
  const { user, updateUser, logout } = useAuth();
  const { t } = useSettings();
  const navigate = useNavigate();
  const [setup, setSetup] = useState(null);
  const [finished, setFinished] = useState(null);
  const [grantMode, setGrantMode] = useState(!user.mfaEnabled);
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [grant, setGrant] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const stageHeading = useRef(null);
  const codeHint = useId();
  const pending = user.mfaRequired;
  const useGrant = pending && user.role === "admin" && grantMode;
  const setupMode = !pending || useGrant;

  useLayoutEffect(() => {
    if (setup || finished) stageHeading.current?.focus();
  }, [setup, finished]);

  async function run(action, body) {
    setBusy(true);
    setError("");
    try {
      const result = await authService.twoFactor(action, body);
      setCode("");
      setPassword("");
      setGrant("");
      if (action === "enroll") setSetup(result);
      else if (action === "confirm") {
        setSetup(null);
        setFinished(result);
      } else {
        updateUser(result.user);
        navigate(action === "verify" ? "/app" : "/app/profile", { replace: true });
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  function submit(event) {
    event.preventDefault();
    if (setup) return run("confirm", { enrollmentId: setup.enrollmentId, code: code.trim() });
    if (!setupMode) return run("verify", { code: code.trim() });
    if (useGrant) return run("enroll", { grant: grant.trim() });
    const action = event.nativeEvent.submitter?.value === "disable" ? "disable" : "enroll";
    return run(action, { password: password || undefined, code: code.trim() || undefined });
  }

  async function signOut() {
    setBusy(true);
    setError("");
    try { await logout(); }
    catch (err) { setError(err.message); setBusy(false); }
  }

  const codeField = (numeric, required = true, label) => <TextInput
    label={t(label || (numeric ? "Authenticator code" : "Recovery code"))} className="input ltr"
    inputMode={numeric ? "numeric" : "text"} autoComplete="one-time-code" value={code}
    onChange={event => setCode(event.target.value)} required={required} maxLength={numeric ? 6 : 64}
    pattern={numeric ? "[0-9]{6}" : undefined} aria-describedby={label ? codeHint : undefined} />;

  return <div className="stack support-form">
    <header><span className="support-icon"><ShieldCheck size={22} aria-hidden="true" /></span>
      <h1>{t("Two-factor authentication")}</h1>
    </header>
    {error && <Alert type="error">{t(error)}</Alert>}
    {finished ? <div className="stack">
      <h2 tabIndex={-1} ref={stageHeading}>{t("Save your recovery codes")}</h2>
      <p>{t("Each code can be used once. Store these codes somewhere safe. They are shown only now.")}</p>
      <ul className="status-list ltr" dir="ltr">{finished.recoveryCodes.map(value => <li key={value}>
        <code style={{ overflowWrap: "anywhere" }}>{value}</code>
      </li>)}</ul>
      <button type="button" className="btn btn-primary" onClick={() => {
        updateUser(finished.user);
        navigate(pending ? "/app" : "/app/profile", { replace: true });
      }}>{t("I saved my recovery codes")}</button>
    </div> : <form className="stack" onSubmit={submit}>
      {setup ? <>
        <h2 tabIndex={-1} ref={stageHeading}>{t("Set up your authenticator app")}</h2>
        <p>{t("Scan the QR code or enter the setup key in your authenticator app, then enter the six-digit code.")}</p>
        <img src={`data:image/svg+xml;base64,${setup.qrSvg}`} alt={t("Authenticator setup QR code")}
          width="176" height="176" style={{ maxInlineSize: "100%", blockSize: "auto" }} />
        <p>{t("Setup key")} <code dir="ltr" style={{ overflowWrap: "anywhere" }}>{setup.setupKey}</code></p>
        {codeField(true)}
        <button className="btn btn-primary" disabled={busy} aria-busy={busy}>{t("Confirm setup")}</button>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => { setSetup(null); setCode(""); setError(""); }}>{t("Start over")}</button>
      </> : !setupMode ? <>
        <p>{t(recoveryMode ? "Enter an unused recovery code." : "Enter the six-digit code from your authenticator app.")}</p>
        {codeField(!recoveryMode)}
        <button className="btn btn-primary" disabled={busy} aria-busy={busy}>{t("Verify and sign in")}</button>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => { setRecoveryMode(!recoveryMode); setCode(""); setError(""); }}>
          {t(recoveryMode ? "Use an authenticator code" : "Use a recovery code")}
        </button>
        {user.role === "admin" && <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => { setGrantMode(true); setCode(""); setError(""); }}>
          {t("Use an administrator enrollment grant")}
        </button>}
      </> : useGrant ? <>
        <p>{t("Administrators must set up two-factor authentication. Enter the enrollment grant issued by your system operator after signing in.")}</p>
        <PasswordInput label={t("Administrator enrollment grant")} autoComplete="off" value={grant}
          onChange={event => setGrant(event.target.value)} required />
        <button className="btn btn-primary" disabled={busy} aria-busy={busy}>{t("Start setup")}</button>
        {user.mfaEnabled && <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => { setGrantMode(false); setGrant(""); setError(""); }}>
          {t("Back to code verification")}
        </button>}
      </> : <>
        <p>{t(user.mfaEnabled ? "Two-factor authentication is enabled." : "Add an authenticator app to protect your account.")}</p>
        {user.hasPassword && <PasswordInput label={t("currentPassword")} autoComplete="current-password"
          value={password} onChange={event => setPassword(event.target.value)} required />}
        {!user.hasPassword && <p>{t("Changing these settings requires a recent Google sign-in.")}</p>}
        {user.mfaEnabled && <>
          {codeField(false, false, "Current authenticator or recovery code")}
          <p id={codeHint}>{t("If you just signed in with a recovery code, you can leave this field blank.")}</p>
        </>}
        <button className="btn btn-primary" disabled={busy} aria-busy={busy}>{t(user.mfaEnabled ? "Replace authenticator app" : "Start setup")}</button>
        {user.mfaEnabled && user.role !== "admin" && <button className="btn btn-danger" value="disable" disabled={busy}>
          {t("Turn off two-factor authentication")}
        </button>}
      </>}
    </form>}
    {!finished && (pending ? <button className="btn btn-secondary" type="button" disabled={busy} onClick={signOut}>{t("logout")}</button>
      : <Link className="btn btn-secondary" to="/app/profile">{t("Back to profile")}</Link>)}
  </div>;
}
