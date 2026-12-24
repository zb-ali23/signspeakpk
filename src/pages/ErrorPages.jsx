import { Link } from "react-router-dom";
import { ShieldAlert, Compass } from "lucide-react";
import { useAuth } from "../contexts/AuthContext.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";

function Shell({ icon: Icon, code, title, text, inApp }) {
  const { t } = useSettings();
  const { user } = useAuth();
  const content = (
    <section className="card error-card">
      <span className="error-icon"><Icon size={24} aria-hidden="true" /></span>
      <div className="error-code"><bdi>{code}</bdi></div>
      <h1>{title}</h1>
      <p className="muted">{text}</p>
      <div className="row error-actions">
        <Link className="btn btn-primary" to={user ? "/app" : "/login"}>{t(user ? "Go to dashboard" : "signIn")}</Link>
        <Link className="btn btn-secondary" to="/">{t("Home")}</Link>
      </div>
    </section>
  );
  if (inApp) return content;
  return <main className="motion-page error-page">{content}</main>;
}

export function NotFound({ inApp }) {
  const { t } = useSettings();
  return <Shell icon={Compass} code="404" title={t("notFound")} text={t("The page you are looking for does not exist or has moved.")} inApp={inApp} />;
}
export function Unauthorized() {
  const { t } = useSettings();
  return <Shell icon={ShieldAlert} code="403" title={t("unauthorized")} text={t("Your account does not have permission to open this page.")} />;
}
