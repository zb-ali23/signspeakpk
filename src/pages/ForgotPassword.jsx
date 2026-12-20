import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { validateEmail } from "../utils/validation.js";
import { useSettings } from "../contexts/SettingsContext.jsx";

export default function ForgotPassword() {
  const { t } = useSettings();
  const supportEmail = import.meta.env.VITE_SUPPORT_EMAIL?.trim();
  return <div>
    <h1>{t("forgotPassword")}</h1>
    <ol style={{ paddingInlineStart: 20 }}>
      <li>{t("Contact the project administrator and confirm your identity.")}</li>
      <li>{t("Ask them to send a reset link to your registered email address.")}</li>
      <li>{t("Open the link within 30 minutes and choose a new password.")}</li>
    </ol>
    {supportEmail && !validateEmail(supportEmail) && <p><a href={`mailto:${supportEmail}`}>{t("Email support")}</a></p>}
    <p className="muted">{t("If you sign in with Google, use Google to recover access to your account.")}</p>
    <Link to="/login" className="btn btn-secondary btn-block" style={{ marginTop: 18 }}>
      <ArrowLeft size={16} className="flip-rtl" />{t("Back to sign in")}
    </Link>
  </div>;
}
