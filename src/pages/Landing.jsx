import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ArrowRightLeft, ScanFace, Type, Video, Volume2 } from "lucide-react";
import BrandMark from "../components/BrandMark.jsx";
import DevBanner from "../components/DevBanner.jsx";
import LanguageSelector from "../components/LanguageSelector.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { useAuth } from "../contexts/AuthContext.jsx";
import { useToast } from "../contexts/ToastContext.jsx";
import { speakWithBrowser } from "../services/speechService.js";
import "../styles/landing.css";

const FEATURES = [
  { icon: ScanFace, title: "Read supported signs", text: "Use your camera to turn supported PSL signs into text when recognition is available." },
  { icon: Type, title: "Reply with an avatar", text: "Type or speak in Urdu or English. The avatar plays reviewed signs where available." },
  { icon: Video, title: "Connect by video", text: "Make one-to-one calls with captions when the calling and caption services are available." },
];

const GREETINGS = [
  { language: "en", label: "english", phrase: "Hello", playLabel: "Play English greeting" },
  { language: "ur", label: "urdu", phrase: "سلام", playLabel: "Play Urdu greeting" },
];

function Greeting({ greeting, onPlay, t }) {
  const { language, label, phrase, playLabel } = greeting;
  return (
    <div className="landing-greeting">
      <span className="landing-greeting-label">{t(label)}</span>
      <div className="landing-greeting-phrase">
        <bdi lang={language}>{phrase}</bdi>
        <button className="icon-btn" type="button" aria-label={t(playLabel)} onClick={() => onPlay(greeting)}>
          <Volume2 aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

export default function Landing() {
  const { settings, update, t } = useSettings();
  const { user } = useAuth();
  const { notify } = useToast();
  const speech = useRef(null);

  useEffect(() => () => speech.current?.abort(), []);

  async function playGreeting({ phrase, language }) {
    speech.current?.abort();
    const controller = new AbortController();
    speech.current = controller;
    const played = await speakWithBrowser(phrase, language, {
      rate: settings.speechRate,
      voiceURI: settings.voiceURI,
      signal: controller.signal,
    });
    if (controller.signal.aborted) return;
    speech.current = null;
    if (!played) {
      notify(t(language === "ur" ? "No Urdu voice is installed in this browser." : "Speech output is not available in this browser."), "warning");
    }
  }

  return (
    <div className="landing-page">
      <DevBanner />
      <a className="skip-link" href="#landing-main">{t("Skip to content")}</a>
      <nav className="landing-header" aria-label={t("mainMenu")}>
        <div className="landing-frame landing-header-inner">
          <Link to="/" className="brand"><BrandMark light size={32} /> <span className="brand-name">SignSpeakPK</span></Link>
          <div className="landing-header-actions">
            <LanguageSelector compact label={t("interfaceLanguage")} value={settings.uiLanguage} onChange={(v) => update({ uiLanguage: v })} />
            {!user && <Link className="btn landing-sign-in" to="/login">{t("signIn")}</Link>}
          </div>
        </div>
      </nav>
      <main id="landing-main" tabIndex={-1}>
        <header className="landing-frame landing-intro">
          <div className="landing-copy">
            <p className="landing-eyebrow">{t("Pakistani Sign Language")}</p>
            <h1>{t("One conversation,")} <span>{t("both ways.")}</span></h1>
            <p className="landing-description">{t("Translate supported signs into Urdu or English, or watch an avatar sign selected phrases.")}</p>
            <Link className="btn landing-start" to={user ? "/app" : "/register"}>
              {t(user ? "dashboard" : "Get started")}
              <ArrowRight className="flip-rtl" aria-hidden="true" />
            </Link>
          </div>
          <div className="landing-composition">
            <div className="landing-portrait">
              <div className="landing-rings" aria-hidden="true" />
              <img src="/landing-signer.webp" width="1100" height="987" alt={t("Signer with one hand raised and the other over his chest")} fetchpriority="high" />
            </div>
            <div className="landing-translation">
              <Greeting greeting={GREETINGS[0]} onPlay={playGreeting} t={t} />
              <div className="landing-exchange" aria-hidden="true">
                <span><ArrowRightLeft /></span>
              </div>
              <Greeting greeting={GREETINGS[1]} onPlay={playGreeting} t={t} />
            </div>
          </div>
        </header>
        <section className="landing-frame landing-features">
          <h2>{t("What the system offers")}</h2>
          <div className="grid grid-3" style={{ marginTop: 18 }}>
            {FEATURES.map((f) => (
              <div key={f.title} className="card feature-card">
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
