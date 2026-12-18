import GoogleSignIn from "../components/GoogleSignIn.jsx";
// User profile (SRS FR 03, FR 37). Communication profile changes layout only, never permissions.
import { useState } from "react";
import { Link } from "react-router-dom";
import { Save, KeyRound, Loader2 } from "lucide-react";
import { TextInput } from "../components/FormControls.jsx";
import { Alert } from "../components/Feedback.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { useAuth } from "../contexts/AuthContext.jsx";
import { useToast } from "../contexts/ToastContext.jsx";
import { authService } from "../services/authService.js";
import { validateName } from "../utils/validation.js";
import { formatDateTime } from "../utils/format.js";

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

  const profiles = [
    { value: "deaf", title: t("profileDeaf"), hint: t("profileDeafHint") },
    { value: "hearing", title: t("profileHearing"), hint: t("profileHearingHint") },
  ];

  return (
    <div className="stack" style={{ gap: 20, maxWidth: 820 }}>
      <div className="page-head">
        <div><h1>{t("profile")}</h1><p>{t("Manage your name and communication profile.")}</p></div>
      </div>
      {failure && <Alert type="error">{failure}</Alert>}
      <div className="grid grid-2">
        <form className="card stack" onSubmit={save} noValidate style={{ gridColumn: "1 / -1" }}>
          <div className="row" style={{ gap: 16 }}>
            <div className="avatar-circle" style={{ width: 56, height: 56, fontSize: "1.3rem" }} aria-hidden="true">{(user.name || "?").slice(0, 1).toUpperCase()}</div>
            <div>
              <div style={{ fontWeight: 700, fontSize: "1.1rem" }}>{user.name}</div>
              <div className="muted ltr">{user.email}</div>
            </div>
            <span className={`badge ${user.role === "admin" ? "badge-blue" : "badge-gray"}`} style={{ marginInlineStart: "auto" }}>{user.role === "admin" ? "Administrator" : "User"}</span>
          </div>
          <div className="divider" />
          <TextInput label={t("fullName")} value={name} onChange={(e) => setName(e.target.value)} error={error} autoComplete="name" />
          <TextInput label={t("email")} value={user.email} disabled hint={t("Email changes are handled by an administrator.")} className="input ltr" />
          <fieldset style={{ border: 0, padding: 0, margin: 0 }}>
            <legend className="label" style={{ marginBottom: 8 }}>{t("communicationProfile")}</legend>
            <div className="choice-grid">
              {profiles.map((p) => (
                <label key={p.value} className={`choice${profile === p.value ? " selected" : ""}`}>
                  <input type="radio" name="profile" value={p.value} checked={profile === p.value} onChange={() => setProfile(p.value)} />
                  <span><strong style={{ display: "block" }}>{p.title}</strong><small>{p.hint}</small></span>
                </label>
              ))}
            </div>
            <small className="muted" style={{ display: "block", marginTop: 6 }}>{t("profileNote")}</small>
          </fieldset>
          <div className="row-between">
            {user.hasPassword !== false && <Link className="btn btn-secondary" to="/app/change-password"><KeyRound size={18} />{t("changePassword")}</Link>}
            <button className="btn btn-primary" disabled={!dirty || busy}>{busy ? <Loader2 size={18} className="spin" /> : <Save size={18} />}{t("save")}</button>
          </div>
        </form>
        <div className="card">
          <h3>{t("Account")}</h3>
          <ul className="status-list">
            <li><span>{t("Role")}</span><strong>{user.role === "admin" ? "Administrator" : "User"}</strong></li>
            <li><span>{t("Created")}</span><span>{user.createdAt ? formatDateTime(user.createdAt, settings.uiLanguage) : t("Not available")}</span></li>
          </ul>
        </div>
        <div className="card">
          <h3>{t("Preferences")}</h3>
          <ul className="status-list">
            <li><span>{t("Interface language")}</span><span>{settings.uiLanguage === "ur" ? t("urdu") : t("english")}</span></li>
            <li><span>{t("Output language")}</span><span>{settings.outputLanguage === "ur" ? t("urdu") : t("english")}</span></li>
            <li><span>{t("History saving")}</span><span>{settings.saveHistory ? t("On") : t("Off")}</span></li>
          </ul>
          <Link to="/app/settings" className="btn btn-ghost btn-sm">{t("Open settings")}</Link>
        </div>
      </div>
      {!user.googleLinked || new URLSearchParams(window.location.search).has("google") ? <GoogleSignIn link linked={user.googleLinked} /> : <p>{t("googleLinked")}</p>}
    </div>
  );
}
