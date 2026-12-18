import { Link } from "react-router-dom";
import { KeyRound, ArrowLeft } from "lucide-react";
import { useSettings } from "../contexts/SettingsContext.jsx";

export default function ForgotPassword() {
  const { t } = useSettings();
  return <div>
    <span className="feature-icon" style={{ marginBottom: 14 }}><KeyRound size={22} /></span>
    <h2>{t("forgotPassword")}</h2>
    <ol style={{ paddingInlineStart: 20 }}>
      <li>Contact the project administrator and confirm your identity.</li>
      <li>Ask them to send a reset link to your registered email address.</li>
      <li>Open the link within 30 minutes and choose a new password.</li>
    </ol>
    <p className="muted">If you sign in with Google, use Google to recover access to your account.</p>
    <Link to="/login" className="btn btn-secondary btn-block" style={{ marginTop: 18 }}>
      <ArrowLeft size={16} className="flip-rtl" />{t("back")} to {t("signIn")}
    </Link>
  </div>;
}
