import CommunicationProfile from "../components/CommunicationProfile.jsx";
import GoogleSignIn from "../components/GoogleSignIn.jsx";
import SessionSecurity from "../components/SessionSecurity.jsx";
// User profile (SRS FR 03, FR 37). Communication profile changes layout only, never permissions.
import { useState } from "react";
import { Link } from "react-router-dom";
import { Save, KeyRound, Loader2, ShieldCheck } from "lucide-react";
import { TextInput } from "../components/FormControls.jsx";
import { Alert } from "../components/Feedback.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { useAuth } from "../contexts/AuthContext.jsx";
import { useToast } from "../contexts/ToastContext.jsx";
import { authService } from "../services/authService.js";
import { validateName } from "../utils/validation.js";
import { formatDateTime } from "../utils/format.js";
import { DEV_MOCKS } from "../config/api.js";

export default function Profile() {
  const { settings, t } = useSettings();
  const { user, updateUser } = useAuth();
  const { notify } = useToast();
  const [name, setName] = useState(user.name || "");
  const [profile, setProfile] = useState(user.profile || "hearing");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const dirty = name.trim() !== (user.name || "") || profile !== user.profile;

  const save = async (e) => {
    e.preventDefault();
    const err = validateName(name);
    setError(err ? t(err) : "");
    if (err) return;
    setBusy(true); setFailure("");
    try {
      const updated = await authService.updateProfile({ name: name.trim(), profile });
      updateUser({ name: updated?.name ?? name.trim(), profile: updated?.profile ?? profile });
      notify(t("saved"), "success", 2000);
    } catch (ex) {
      setFailure(ex.code === "network" || ex.code === "not_configured" ? t("The server could not be reached. Your profile was not changed.") : t(ex.message));
    } finally { setBusy(false); }
  };

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="page-head">
        <div><h1>{t("profile")}</h1><p>{t("Manage your name and communication profile.")}</p></div>
      </div>
      {failure && <Alert type="error">{failure}</Alert>}
      <div className="profile-layout">
        <form className="card stack" onSubmit={save} noValidate>
          <div className="row profile-identity">
            <div className="avatar-circle" aria-hidden="true">{(user.name || "?").slice(0, 1).toUpperCase()}</div>
            <div>
              <strong><bdi>{user.name}</bdi></strong>
              <div className="muted"><bdi>{user.email}</bdi></div>
            </div>
            <span className={`badge ${user.role === "admin" ? "badge-blue" : "badge-gray"}`} style={{ marginInlineStart: "auto" }}>{t(user.role === "admin" ? "Administrator" : "User")}</span>
          </div>
          <div className="divider" />
          <TextInput label={t("fullName")} value={name} onChange={(e) => setName(e.target.value)} error={error} autoComplete="name" />
          <TextInput label={t("email")} value={user.email} disabled hint={t("Email changes are handled by an administrator.")} className="input ltr" />
          <CommunicationProfile value={profile} onChange={setProfile} compact />
          <div className="row-between">
            {user.hasPassword !== false && <Link className="btn btn-secondary" to="/app/change-password"><KeyRound size={18} />{t("changePassword")}</Link>}
            <button className="btn btn-primary" disabled={!dirty || busy}>{busy ? <Loader2 size={18} className="spin" /> : <Save size={18} />}{t("save")}</button>
          </div>
        </form>
        <div className="stack profile-side">
          <section className="card">
            <div className="card-head"><h2 className="row"><ShieldCheck size={20} aria-hidden="true" />{t("Account")}</h2></div>
            <ul className="status-list">
              <li><span>{t("Role")}</span><strong>{t(user.role === "admin" ? "Administrator" : "User")}</strong></li>
              <li><span>{t("Created")}</span><span>{user.createdAt ? formatDateTime(user.createdAt, settings.uiLanguage) : t("Not available")}</span></li>
            </ul>
            <Link to="/app/settings" className="btn btn-secondary">{t("Open settings")}</Link>
            {!DEV_MOCKS && <Link to="/app/mfa" className="btn btn-secondary" style={{ marginInlineStart: "0.5rem" }}>
              {t("Two-factor authentication")}
            </Link>}
          </section>
          {!user.googleLinked || new URLSearchParams(window.location.search).has("google") ? <GoogleSignIn link linked={user.googleLinked} /> :
            <Alert type="success" className="profile-google-linked">{t("googleLinked")}</Alert>}
        </div>
      </div>
      {!DEV_MOCKS && <SessionSecurity />}
    </div>
  );
}
