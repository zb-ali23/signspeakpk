import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Check, HandHelping, Info, LogOut } from "lucide-react";
import { request, setCsrfToken } from "../services/http.js";
import { useAuth } from "../contexts/AuthContext.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { Alert, Spinner } from "../components/Feedback.jsx";

const profiles = [
  { value: "deaf", title: "Deaf or hard of hearing", description: "Show captions and a signing avatar.", Icon: HandHelping },
  { value: "hearing", title: "profileHearing", description: "Show captions only." },
];

export default function Onboarding() {
  const { user, updateUser, logout } = useAuth();
  const { t } = useSettings();
  const navigate = useNavigate();
  const [profile, setProfile] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (user.profile) return <Navigate to="/app" replace />;

  async function submit(event) {
    event.preventDefault();
    if (!profile || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await request("/auth/onboarding", { method: "POST", body: { profile } });
      setCsrfToken(result.csrfToken);
      updateUser(result.user);
      navigate("/app", { replace: true });
    } catch (err) {
      setError(t(err.message));
      setBusy(false);
    }
  }

  return (
    <form className="onboarding-form" onSubmit={submit}>
      <header>
        <h1>{t("communicationProfile")}</h1>
        <p className="subtitle">{t("Choose how you’d like to follow video calls.")}</p>
      </header>
      {error && <Alert type="error">{error}</Alert>}
      <fieldset className="onboarding-options" aria-describedby="onboarding-note" disabled={busy}>
        <legend className="sr-only">{t("communicationProfile")}</legend>
        {profiles.map(({ value, title, description, Icon }) => (
          <label className="onboarding-option" key={value}>
            <span className="onboarding-option-icon" aria-hidden="true">
              {Icon ? <Icon size={25} /> : <span className="onboarding-caption-mark">CC</span>}
            </span>
            <span className="onboarding-option-copy">
              <strong id={`onboarding-${value}-title`}>{t(title)}</strong>
              <small id={`onboarding-${value}-description`}>{t(description)}</small>
            </span>
            <input type="radio" name="profile" value={value} checked={profile === value} required
              aria-labelledby={`onboarding-${value}-title`} aria-describedby={`onboarding-${value}-description`}
              onChange={() => setProfile(value)} />
          </label>
        ))}
      </fieldset>
      <p className="onboarding-note" id="onboarding-note">
        <Info size={17} aria-hidden="true" />
        {t("This only changes your layout. Permissions stay the same.")}
      </p>
      <div className="onboarding-actions">
        <button className="btn btn-primary" type="submit" disabled={!profile || busy} aria-busy={busy}>
          {busy ? <Spinner /> : <Check size={19} aria-hidden="true" />}
          {t("Save preferences")}
        </button>
        <button type="button" className="btn onboarding-sign-out" disabled={busy}
          onClick={() => logout().catch((err) => setError(t(err.message)))}>
          <LogOut size={17} className="flip-rtl" aria-hidden="true" />
          {t("logout")}
        </button>
      </div>
    </form>
  );
}

