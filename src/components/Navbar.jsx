import { Link } from "react-router-dom";
import { Menu } from "lucide-react";
import LanguageSelector from "./LanguageSelector.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { useAuth } from "../contexts/AuthContext.jsx";

export default function Navbar({ onMenu, menuOpen }) {
  const { settings, update, t } = useSettings();
  const { user } = useAuth();
  const initials = (user?.name || "?").split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  return (
    <header className="topbar">
      <button className="icon-btn menu-btn" onClick={onMenu} aria-label={t("Open menu")} aria-expanded={menuOpen} aria-controls="mobile-navigation" aria-haspopup="dialog"><Menu size={22} aria-hidden="true" /></button>
      <div className="spacer" />
      <LanguageSelector compact label={t("interfaceLanguage")} value={settings.uiLanguage} onChange={(v) => update({ uiLanguage: v })} />
      {user && (
        <Link className="user-chip" to="/app/profile" aria-label={t("profile")}>
          <span className="avatar-circle" aria-hidden="true">{initials}</span>
          <div className="user-meta" style={{ lineHeight: 1.2 }}>
            <div style={{ fontWeight: 600, fontSize: "0.88rem" }}><bdi>{user.name}</bdi></div>
          </div>
        </Link>
      )}
    </header>
  );
}
