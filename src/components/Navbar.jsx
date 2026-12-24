import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, History, LogOut, Menu, Settings, UserRound } from "lucide-react";
import LanguageSelector from "./LanguageSelector.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { useAuth } from "../contexts/AuthContext.jsx";

function ProfileDropdown({ user, initials, onLogout, t }) {
  const disclosure = useRef(null);
  const close = () => { disclosure.current.open = false; };

  useEffect(() => {
    const dismiss = event => {
      if (!disclosure.current.contains(event.target)) close();
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, []);

  return (
    <details className="dashboard-profile" ref={disclosure}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) close(); }}
      onKeyDown={event => {
        if (event.key !== "Escape" || !event.currentTarget.open) return;
        close();
        event.currentTarget.querySelector("summary").focus();
      }}>
      <summary aria-label={`${t("Account")} · ${user.name}`}>
        <span className="avatar-circle" aria-hidden="true">{initials}</span>
        <bdi className="dashboard-profile-name">{user.name}</bdi>
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <div className="dashboard-profile-links">
        <Link to="/app/profile" onClick={close}><UserRound size={18} aria-hidden="true" />{t("profile")}</Link>
        <Link to="/app/history" onClick={close}><History size={18} aria-hidden="true" />{t("history")}</Link>
        <Link to="/app/settings" onClick={close}><Settings size={18} aria-hidden="true" />{t("settings")}</Link>
        <button type="button" onClick={() => { close(); onLogout(); }}><LogOut size={18} aria-hidden="true" />{t("logout")}</button>
      </div>
    </details>
  );
}

export default function Navbar({ onMenu, menuOpen, workspaceTitle, sidebarCollapsed, onSidebarToggle, onLogout }) {
  const { settings, update, t } = useSettings();
  const { user } = useAuth();
  const initials = (user?.name || "?").split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  return (
    <header className="topbar">
      <button className="icon-btn menu-btn" onClick={onMenu} aria-label={t("Open menu")} aria-expanded={menuOpen} aria-controls="mobile-navigation" aria-haspopup="dialog"><Menu size={22} aria-hidden="true" /></button>
      {workspaceTitle && <>
        <button className="icon-btn dashboard-sidebar-toggle" type="button" onClick={onSidebarToggle}
          aria-label={t(sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar")} aria-expanded={!sidebarCollapsed}
          aria-controls="desktop-navigation"><Menu size={22} aria-hidden="true" /></button>
        <span className="dashboard-topbar-title">{workspaceTitle}</span>
      </>}
      <div className="spacer" />
      <LanguageSelector compact label={t("interfaceLanguage")} value={settings.uiLanguage} onChange={(v) => update({ uiLanguage: v })} />
      {user && (workspaceTitle ? <ProfileDropdown user={user} initials={initials} onLogout={onLogout} t={t} /> : (
        <Link className="user-chip" to="/app/profile" aria-label={t("profile")}>
          <span className="avatar-circle" aria-hidden="true">{initials}</span>
          <div className="user-meta" style={{ lineHeight: 1.2 }}>
            <div style={{ fontWeight: 600, fontSize: "0.88rem" }}><bdi>{user.name}</bdi></div>
          </div>
        </Link>
      ))}
    </header>
  );
}
