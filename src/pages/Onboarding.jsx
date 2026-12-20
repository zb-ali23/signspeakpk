import CommunicationProfile from "../components/CommunicationProfile.jsx";
import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { request, setCsrfToken } from "../services/http.js";
import { useAuth } from "../contexts/AuthContext.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { Alert } from "../components/Feedback.jsx";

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
    <form className="card stack" onSubmit={submit}>
      <h1>{t("communicationProfile")}</h1>
      {error && <Alert type="error">{error}</Alert>}
      <CommunicationProfile value={profile} onChange={setProfile} hiddenLegend />
      <div className="row">
        <button className="btn btn-primary" disabled={!profile || busy}>{t("save")}</button>
        <button type="button" className="btn btn-secondary" disabled={busy}
          onClick={() => logout().catch((err) => setError(t(err.message)))}>{t("logout")}</button>
      </div>
    </form>
  );
}

