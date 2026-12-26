import { Link } from "react-router-dom";
import { ArrowLeft, KeyRound, Mail } from "lucide-react";
import { validateEmail } from "../utils/validation.js";
import { useSettings } from "../contexts/SettingsContext.jsx";

export default function ForgotPassword() {
  const { t } = useSettings();
  const supportEmail = import.meta.env.VITE_SUPPORT_EMAIL?.trim();
  return <div className="stack support-form">
    <header><span className="support-icon"><KeyRound size={22} aria-hidden="true" /></span><h1>{t("forgotPassword")}</h1></header>
    <ol className="recovery-steps">
      <li>{t("Contact the project administrator and confirm your identity.")}</li>
      <li>{t("Ask them to send a reset link to your registered email address.")}</li>
      <li>{t("Open the link within 30 minutes and choose a new password.")}</li>
    </ol>
    {supportEmail && !validateEmail(supportEmail) && <a className="btn btn-primary" href={`mailto:${encodeURIComponent(supportEmail).replace("%40", "@")}`}><Mail size={18} aria-hidden="true" />{t("Email support")}</a>}
    <p className="muted">{t("If you sign in with Google, use Google to recover access to your account.")}</p>
    <Link to="/login" className="btn btn-secondary btn-block">
      <ArrowLeft size={16} className="flip-rtl" aria-hidden="true" />{t("Back to sign in")}
    </Link>
  </div>;
}
