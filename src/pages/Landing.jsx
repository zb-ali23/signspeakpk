import { Link } from "react-router-dom";
import { ScanFace, Type, Video, ArrowRight } from "lucide-react";
import BrandMark from "../components/BrandMark.jsx";
import DevBanner from "../components/DevBanner.jsx";
import LanguageSelector from "../components/LanguageSelector.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { useAuth } from "../contexts/AuthContext.jsx";

const FEATURES = [
  { icon: ScanFace, title: "Read supported signs", text: "Use your camera to turn supported PSL signs into text when recognition is available." },
  { icon: Type, title: "Reply with an avatar", text: "Type or speak in Urdu or English. The avatar plays reviewed signs where available." },
  { icon: Video, title: "Connect by video", text: "Make one-to-one calls with captions when the calling and caption services are available." },
];

export default function Landing() {
  const { settings, update, t } = useSettings();
  const { user } = useAuth();
  return (
    <div>
      <DevBanner />
      <a className="skip-link" href="#landing-main">{t("Skip to content")}</a>
      <nav className="landing-nav" aria-label={t("mainMenu")}>
        <Link to="/" className="brand"><BrandMark /> <span className="brand-name">SignSpeakPK</span></Link>
        <div className="row">
          <LanguageSelector compact label={t("interfaceLanguage")} value={settings.uiLanguage} onChange={(v) => update({ uiLanguage: v })} />
          {!user && <Link className="btn btn-secondary" to="/login">{t("signIn")}</Link>}
        </div>
      </nav>
      <main id="landing-main" tabIndex={-1}>
      <header className="landing-hero">
        <div className="inner">
          <div>
            <h1>{t("Pakistani Sign Language, translated both ways")}</h1>
            <p className="lead">{t("Use Pakistani Sign Language, Urdu or English to communicate through your browser.")}</p>
            <div className="row" style={{ marginTop: 22 }}>
              <Link className="btn btn-primary btn-lg" to={user ? "/app" : "/register"}>{t(user ? "dashboard" : "Get started")} <ArrowRight size={18} className="flip-rtl" aria-hidden="true" /></Link>
            </div>
          </div>
          <figure className="conversation-image">
            <img src="/conversation.webp" alt={t("Two people facing each other across a laptop")} width="960" height="720" fetchpriority="high" />
          </figure>
        </div>
      </header>
      <section className="section">
        <h2>{t("What the system offers")}</h2>
        <div className="grid grid-3" style={{ marginTop: 18 }}>
          {FEATURES.map((f) => (
            <div key={t(f.title)} className="card feature-card">
              <span className="feature-icon"><f.icon size={22} aria-hidden="true" /></span>
              <h3>{t(f.title)}</h3>
              <p>{t(f.text)}</p>
            </div>
          ))}
        </div>
        <p className="landing-note">{t("Availability depends on your browser and the services connected to SignSpeakPK. Camera video and audio are not stored.")}</p>
      </section>
      </main>
      <footer className="landing-footer">
        SignSpeakPK · {t("university")}
      </footer>
    </div>
  );
}
