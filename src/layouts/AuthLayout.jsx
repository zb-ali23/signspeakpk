import { Outlet, Link } from "react-router-dom";
import { Hand, Languages, Mic, ShieldCheck } from "lucide-react";
import BrandMark from "../components/BrandMark.jsx";
import DevBanner from "../components/DevBanner.jsx";
import LanguageSelector from "../components/LanguageSelector.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import handScanner from "../assets/auth-scanner-preview.webp";

export default function AuthLayout() {
  const { settings, update, t } = useSettings();
  return (
    <>
      <DevBanner />
      <main className="auth-shell">
        <section className="intro-panel">
          <Link to="/" className="brand">
            <BrandMark size={18} light />
            <span lang="en" dir="ltr">SignSpeak<span className="brand-accent">PK</span></span>
          </Link>

          <div className="visual-card">
            <div className="scanner-frame">
              <div className="scanner-topline">
                <span className="scanner-label"><Hand size={17} aria-hidden="true" /> <bdi>PSL</bdi></span>
                <span className="scanner-preview">{t("authTranslationExample")}</span>
              </div>
              <img className="hand-scanner" src={handScanner} alt="" loading="lazy" />
              <ul className="language-flow">
                <li className="flow-language">{t("urdu")}</li>
                <li className="flow-main"><Hand size={23} aria-hidden="true" /> <bdi>PSL</bdi></li>
                <li className="flow-language">{t("english")}</li>
              </ul>
            </div>
            <div className="visual-bottom">
              <div className="translation-bubble">
                <span className="bubble-tag" lang="en" dir="ltr">PSL</span>
                <p lang="en" dir="ltr">Hello, how are you?</p>
                <strong lang="ur" dir="rtl">ہیلو، آپ کیسے ہیں؟</strong>
              </div>
              <div className="voice-pill">
                <span className="voice-wave" aria-hidden="true"><i /><i /><i /><i /><i /></span>
                <span>{t("authUrduVoice")}</span>
                <span className="voice-mic"><Mic size={24} aria-hidden="true" /></span>
              </div>
            </div>
          </div>

          <div className="intro-copy">
            <p className="intro-title">
              {settings.uiLanguage === "en" ? (
                <>Pakistani Sign Language,<br />translated <em>both ways.</em></>
              ) : t("Pakistani Sign Language, translated both ways")}
            </p>
            <p className="intro-sub">{t("authSignSpeakType")}</p>
            <ul className="auth-feature-list">
              <li><Languages size={18} aria-hidden="true" /> {t("featureBidirectional")}</li>
              <li><Mic size={18} aria-hidden="true" /> {t("authCameraVoice")}</li>
              <li><ShieldCheck size={18} aria-hidden="true" /> {t("authPrivateHistory")}</li>
            </ul>
          </div>
        </section>

        <section className="form-panel">
          <div className="form-top">
            <LanguageSelector compact shortEnglish label={t("interfaceLanguage")} value={settings.uiLanguage} onChange={(v) => update({ uiLanguage: v })} />
          </div>
          <div className="form-content">
            <Outlet />
          </div>
        </section>
      </main>
    </>
  );
}
