import { Outlet, Link } from "react-router-dom";
import { CheckCircle2 } from "lucide-react";
import BrandMark from "../components/BrandMark.jsx";
import DevBanner from "../components/DevBanner.jsx";
import LanguageSelector from "../components/LanguageSelector.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";

export default function AuthLayout() {
  const { settings, update, t } = useSettings();
  return (
    <>
      <DevBanner />
      <div className="auth-shell">
        <aside className="auth-aside">
          <Link to="/" className="brand" style={{ padding: 0 }}>
            <BrandMark light />
            <div><div className="brand-name">SignSpeakPK</div><div className="brand-sub">{t("tagline")}</div></div>
          </Link>
          <div>
            <h1>{t("Two way communication between PSL and Urdu or English")}</h1>
            <ul>
              <li><CheckCircle2 size={18} />{t("Live PSL recognition from your camera, shown as text and speech")}</li>
              <li><CheckCircle2 size={18} />{t("Urdu or English text and speech shown as PSL signs by an avatar")}</li>
              <li><CheckCircle2 size={18} />{t("One to one video calls with subtitles")}</li>
              <li><CheckCircle2 size={18} />{t("Camera video and audio are never stored by the application")}</li>
            </ul>
          </div>
          <small style={{ color: "#97a5bf" }}>{t("university")} · Final Year Project</small>
        </aside>
        <main className="auth-main">
          <div className="auth-card">
            <div className="row-between" style={{ marginBottom: 18 }}>
              <Link to="/" className="row" style={{ color: "var(--navy)", fontWeight: 700 }}><BrandMark size={18} /> SignSpeakPK</Link>
              <LanguageSelector compact value={settings.uiLanguage} onChange={(v) => update({ uiLanguage: v })} />
            </div>
            <Outlet />
          </div>
        </main>
      </div>
    </>
  );
}
