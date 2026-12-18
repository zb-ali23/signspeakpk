import { NavLink } from "react-router-dom";
import { X, LayoutDashboard, ScanFace, Type, Mic, Video, History, BookOpen, MessageSquare, UserRound, Settings, Users, LogOut } from "lucide-react";
import BrandMark from "./BrandMark.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { useAuth } from "../contexts/AuthContext.jsx";

export const NAV = [
  { to: "/app", key: "dashboard", icon: LayoutDashboard, end: true },
  { to: "/app/recognition", key: "recognition", icon: ScanFace },
  { to: "/app/text-to-sign", key: "textToSign", icon: Type },
  { to: "/app/voice-to-sign", key: "voiceToSign", icon: Mic },
  { to: "/app/video-call", key: "videoCall", icon: Video },
  { to: "/app/history", key: "history", icon: History },
  { to: "/app/vocabulary", key: "vocabulary", icon: BookOpen },
  { to: "/app/feedback", key: "feedback", icon: MessageSquare },
];
const ACCOUNT = [
  { to: "/app/profile", key: "profile", icon: UserRound },
  { to: "/app/settings", key: "settings", icon: Settings },
];

export default function Sidebar({ onClose, onNavigate, onLogout }) {
  const { t } = useSettings();
  const { isAdmin } = useAuth();
  const link = (item) => {
    const I = item.icon;
    return (
      <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => `nav-link${isActive ? " active" : ""}`} onClick={onNavigate}>
        <I size={18} aria-hidden="true" />
        <span>{t(item.key)}</span>
      </NavLink>
    );
  };
  return (
    <aside className="sidebar" aria-label={t("mainMenu")}>
      {onClose && <button className="icon-btn drawer-close" type="button" onClick={onClose} aria-label={t("Close menu")}>
        <X size={22} aria-hidden="true" />
      </button>}
      <div className="brand">
        <BrandMark light />
        <div>
          <div className="brand-name">SignSpeakPK</div>
          <div className="brand-sub">{t("PSL Translation System")}</div>
        </div>
      </div>
      <nav aria-label={t("mainMenu")}>
        <div className="nav-label">{t("mainMenu")}</div>
        {NAV.map(link)}
        <div className="nav-label">{t("profile")}</div>
        {ACCOUNT.map(link)}
        {isAdmin && (
          <>
            <div className="nav-label">{t("adminMenu")}</div>
            {link({ to: "/app/admin/accounts", key: "accounts", icon: Users })}
          </>
        )}
        <button className="nav-link" style={{ width: "100%", border: 0, background: "transparent", cursor: "pointer", font: "inherit", color: "#dbe3f0" }} onClick={onLogout}>
          <LogOut size={18} aria-hidden="true" /><span>{t("logout")}</span>
        </button>
      </nav>
      <div className="sidebar-footer">
        Final Year Project, BSCS<br />Shifa Tameer-e-Millat University
      </div>
    </aside>
  );
}
