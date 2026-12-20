import { Outlet, Link } from "react-router-dom";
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
          <div className="auth-story">
            <img src="/conversation.webp" alt="" loading="lazy" width="960" height="720" />
            <strong>{t("Pakistani Sign Language, translated both ways")}</strong>
            <p>{t("Use Pakistani Sign Language, Urdu or English to communicate through your browser.")}</p>
          </div>
        </aside>
        <main className="auth-main">
          <div className="auth-card">
            <div className="row-between auth-header">
              <Link to="/" className="brand"><BrandMark size={18} /> <span className="brand-name">SignSpeakPK</span></Link>
              <LanguageSelector compact label={t("interfaceLanguage")} value={settings.uiLanguage} onChange={(v) => update({ uiLanguage: v })} />
            </div>
            <Outlet />
          </div>
        </main>
      </div>
    </>
  );
}
