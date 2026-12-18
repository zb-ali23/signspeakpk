import { Link } from "react-router-dom";
import { ScanFace, Type, Video, ShieldCheck, Languages, ArrowRight, CheckCircle2 } from "lucide-react";
import BrandMark from "../components/BrandMark.jsx";
import DevBanner from "../components/DevBanner.jsx";
import LanguageSelector from "../components/LanguageSelector.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { useAuth } from "../contexts/AuthContext.jsx";

const FEATURES = [
  { icon: ScanFace, title: "Live PSL recognition", text: "Sign in front of your camera. Accepted signs appear as Urdu or English text, and a readable sentence is formed at the end of a phrase." },
  { icon: Type, title: "Text and voice to PSL", text: "Type or speak Urdu or English. Matched words and phrases are shown as PSL signs by an animated avatar." },
  { icon: Video, title: "Video calls with subtitles", text: "One to one calls with captions for each participant, and an avatar panel for Deaf or Hard of Hearing users." },
  { icon: Languages, title: "Urdu and English", text: "Choose Urdu right-to-left or English layout." },
  { icon: ShieldCheck, title: "Privacy by design", text: "Camera video and audio are processed live and never stored. External services are used only after you agree." },
];

export default function Landing() {
  const { settings, update, t } = useSettings();
  const { user } = useAuth();
  return (
    <div>
      <DevBanner />
      <nav className="landing-nav" aria-label="Site">
        <Link to="/" className="row" style={{ color: "var(--navy)" }}><BrandMark /> <span className="brand-name">SignSpeakPK</span></Link>
        <div className="row">
          <LanguageSelector compact value={settings.uiLanguage} onChange={(v) => update({ uiLanguage: v })} />
          {user ? <Link className="btn btn-primary" to="/app">{t("dashboard")}</Link> : <>
            <Link className="btn btn-ghost hide-sm" to="/login">{t("signIn")}</Link>
            <Link className="btn btn-primary" to="/register">{t("register")}</Link>
          </>}
        </div>
      </nav>
      <header className="landing-hero">
        <div className="inner">
          <div>
            <span className="eyebrow">Final Year Project · STMU Islamabad</span>
            <h1>{t("Pakistani Sign Language, translated both ways")}</h1>
            <p className="lead">{t("SignSpeakPK helps PSL users and people who use Urdu or English communicate using an ordinary camera, a microphone and a web browser.")}</p>
            <div className="row" style={{ marginTop: 22 }}>
              <Link className="btn btn-primary btn-lg" to={user ? "/app" : "/register"}>{t("Get started")} <ArrowRight size={18} className="flip-rtl" /></Link>
              <Link className="btn btn-secondary btn-lg" to="/login">{t("signIn")}</Link>
            </div>
          </div>
          <div className="hero-panel">
            <div className="output-label">{t("How it works")}</div>
            <ol style={{ paddingInlineStart: 20, margin: "8px 0 0" }}>
              <li style={{ marginBottom: 10 }}><strong>{t("Sign naturally.")}</strong> {t("The camera feed is analyzed by the recognition service on the server.")}</li>
              <li style={{ marginBottom: 10 }}><strong>{t("Read and listen.")}</strong> {t("Accepted signs are shown in order, with an optional generated sentence and speech.")}</li>
              <li style={{ marginBottom: 10 }}><strong>{t("Reply in Urdu or English.")}</strong> {t("Your message is shown as PSL signs by the avatar.")}</li>
            </ol>
            <hr className="divider" />
            <div className="row muted" style={{ fontSize: "0.85rem" }}><CheckCircle2 size={16} color="var(--green)" /> {t("Uncertain or unsupported input is reported, never guessed.")}</div>
          </div>
        </div>
      </header>
      <section className="section">
        <h2>{t("What the system offers")}</h2>
        <p className="muted">{t("Recognition, cloud speech and avatar coverage depend on the deployed model, providers and reviewed sign clips.")}</p>
        <div className="grid grid-3" style={{ marginTop: 18 }}>
          {FEATURES.map((f) => (
            <div key={t(f.title)} className="card feature-card">
              <span className="feature-icon"><f.icon size={22} aria-hidden="true" /></span>
              <h3>{t(f.title)}</h3>
              <p>{t(f.text)}</p>
            </div>
          ))}
        </div>
      </section>
      <footer className="landing-footer">
        SignSpeakPK · AI Based Pakistani Sign Language Translation and Communication System · Department of Computing, {t("university")}
      </footer>
    </div>
  );
}
