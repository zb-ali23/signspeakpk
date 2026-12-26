import { Link, useMatch } from "react-router-dom";
import RouteOutlet from "../routes/RouteOutlet.jsx";
import { ShieldCheck } from "lucide-react";
import BrandMark from "../components/BrandMark.jsx";
import DevBanner from "../components/DevBanner.jsx";
import LanguageSelector from "../components/LanguageSelector.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import signingCouple from "../assets/login-signing-couple.webp";

export default function AuthLayout() {
  const { settings, update, t } = useSettings();
  const isLogin = Boolean(useMatch("/login"));
  const isRegister = Boolean(useMatch("/register"));
  const isOnboarding = Boolean(useMatch("/app/onboarding"));
  const pageClass = isLogin ? "login-shell" : isRegister ? "register-shell" : isOnboarding ? "onboarding-shell" : "support-shell";
  return (
    <>
      <DevBanner />
      <main className={`auth-shell auth-branded ${pageClass}`}>
        <section className="intro-panel">
          <Link to="/" className="brand">
            <BrandMark size={18} light />
            <span lang="en" dir="ltr">SignSpeak<span className="brand-accent">PK</span></span>
          </Link>

          <img className="login-illustration" src={signingCouple} width="1400" height="959" alt="" loading="lazy" />
          <div className="login-intro">
            <p className="login-tagline"><span>{t("One conversation,")}</span><strong>{t("both ways.")}</strong></p>
            <p className="login-description">{t("Communicate in Pakistani Sign Language, Urdu and English.")}</p>
            <p className="login-privacy"><ShieldCheck size={24} aria-hidden="true" />{t("Translation history is off by default.")}</p>
          </div>
        </section>

        <section className="form-panel">
          <div className="form-top">
            <LanguageSelector compact label={t("interfaceLanguage")} value={settings.uiLanguage} onChange={(v) => update({ uiLanguage: v })} />
          </div>
          <div className="form-content" data-route-outlet>
            <RouteOutlet />
          </div>
        </section>
      </main>
    </>
  );
}
