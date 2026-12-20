import { Link } from "react-router-dom";
import { ShieldAlert, Compass } from "lucide-react";
import { useAuth } from "../contexts/AuthContext.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";

function Shell({ icon: Icon, code, title, text, inApp }) {
  const { t } = useSettings();
  const { user } = useAuth();
  const content = (
    <div className="card" style={{ maxWidth: 520, margin: inApp ? "40px auto" : "0 auto", textAlign: "center", padding: 36 }}>
      <Icon size={44} color="var(--navy)" aria-hidden="true" />
      <div className="muted" style={{ marginTop: 10, fontWeight: 700, letterSpacing: ".1em" }}>{code}</div>
      <h1>{title}</h1>
      <p className="muted">{text}</p>
      <div className="row" style={{ justifyContent: "center" }}>
        <Link className="btn btn-primary" to={user ? "/app" : "/login"}>{t(user ? "Go to dashboard" : "signIn")}</Link>
        <Link className="btn btn-secondary" to="/">{t("Home")}</Link>
      </div>
    </div>
  );
  if (inApp) return content;
  return <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 20 }}>{content}</div>;
}

export function NotFound({ inApp }) {
  const { t } = useSettings();
  return <Shell icon={Compass} code="404" title={t("notFound")} text={t("The page you are looking for does not exist or has moved.")} inApp={inApp} />;
}
export function Unauthorized() {
  const { t } = useSettings();
  return <Shell icon={ShieldAlert} code="403" title={t("unauthorized")} text={t("Your account does not have permission to open this page.")} />;
}
