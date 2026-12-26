import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowDown, ArrowRight, ArrowRightLeft, Menu, Volume2, X } from "lucide-react";
import BrandMark from "../components/BrandMark.jsx";
import DevBanner from "../components/DevBanner.jsx";
import LanguageSelector from "../components/LanguageSelector.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { useAuth } from "../contexts/AuthContext.jsx";
import { useToast } from "../contexts/ToastContext.jsx";
import LandingSections, { landingLinks } from "../components/LandingSections.jsx";
import { useActiveLandingSection, useLandingReveals } from "../hooks/useLandingScroll.js";
import "../styles/landing.css";

const GREETINGS = [
  { language: "en", label: "english", phrase: "Hello", source: "/audio/hello-en.wav", playLabel: "Play English greeting" },
  { language: "ur", label: "urdu", phrase: "سلام", source: "/audio/salam-ur.wav", playLabel: "Play Urdu greeting" },
];

function Greeting({ greeting, onPlay, playing, t }) {
  const { language, label, phrase, playLabel } = greeting;
  return (
    <div className="landing-greeting">
      <span className="landing-greeting-label">{t(label)}</span>
      <div className="landing-greeting-phrase">
        <bdi lang={language}>{phrase}</bdi>
        <button className="icon-btn" type="button" aria-label={t(playLabel)}
          data-speaking={playing ? "" : undefined} onClick={() => onPlay(greeting)}>
          <Volume2 aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

function LandingComposition() {
  const { t } = useSettings();
  const { notify } = useToast();
  const audio = useRef(null);
  const composition = useRef(null);
  const [playingLanguage, setPlayingLanguage] = useState(null);

  useEffect(() => () => {
    const clip = audio.current;
    audio.current = null;
    clip?.pause();
  }, []);
  useEffect(() => {
    const hero = composition.current;
    const mouseMotion = window.matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)");
    const settle = window.setTimeout(() => hero.setAttribute("data-motion-settled", ""), 5000);
    let inView = false;
    let frame = 0;

    function resetParallax() {
      cancelAnimationFrame(frame);
      hero.style.removeProperty("--landing-pointer-x");
      hero.style.removeProperty("--landing-pointer-y");
    }

    function updateVisibility() {
      const active = inView && !document.hidden;
      hero.toggleAttribute("data-motion-active", active);
      if (!active) resetParallax();
    }

    function move(event) {
      const canMove = () => mouseMotion.matches && hero.hasAttribute("data-motion-active")
        && !document.documentElement.classList.contains("reduced-motion");
      if (event.pointerType !== "mouse" || !canMove()) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!canMove()) return;
        const bounds = hero.getBoundingClientRect();
        const x = (event.clientX - bounds.left) / bounds.width - 0.5;
        const y = (event.clientY - bounds.top) / bounds.height - 0.5;
        const distance = Math.max(0.5, Math.hypot(x, y));
        hero.style.setProperty("--landing-pointer-x", `${x / distance * 5}px`);
        hero.style.setProperty("--landing-pointer-y", `${y / distance * 5}px`);
      });
    }

    let observer;
    if (typeof IntersectionObserver === "function") {
      try {
        observer = new IntersectionObserver(([entry]) => {
          inView = entry.isIntersecting;
          updateVisibility();
        });
        observer.observe(hero);
      } catch {
        observer?.disconnect();
      }
    }
    document.addEventListener("visibilitychange", updateVisibility);
    hero.addEventListener("pointermove", move, { passive: true });
    hero.addEventListener("pointerleave", resetParallax);
    mouseMotion.addEventListener("change", resetParallax);
    return () => {
      window.clearTimeout(settle);
      observer?.disconnect();
      document.removeEventListener("visibilitychange", updateVisibility);
      hero.removeEventListener("pointermove", move);
      hero.removeEventListener("pointerleave", resetParallax);
      mouseMotion.removeEventListener("change", resetParallax);
      resetParallax();
    };
  }, []);

  function playGreeting({ source, language }) {
    const previous = audio.current;
    const clip = new Audio(source);
    audio.current = clip;
    previous?.pause();
    setPlayingLanguage(null);

    function showPlayback(playing) {
      if (audio.current === clip) setPlayingLanguage(playing ? language : null);
    }
    function finish(failed = false) {
      if (audio.current !== clip) return;
      audio.current = null;
      setPlayingLanguage(null);
      if (failed) notify(t("Could not play the greeting. Please try again."), "warning");
    }

    clip.onplaying = () => showPlayback(true);
    clip.onwaiting = clip.onpause = () => showPlayback(false);
    clip.onended = () => finish();
    clip.onerror = () => finish(true);
    clip.play().catch(() => finish(true));
  }

  return (
    <div className="landing-composition" ref={composition}>
      <div className="landing-portrait">
        <div className="landing-rings" aria-hidden="true">
          <svg className="landing-ring-lines" viewBox="0 0 100 100">
            <circle className="landing-ring-stroke" cx="50" cy="50" r="49.7" pathLength="1" />
            <circle className="landing-ring-stroke" cx="50" cy="50" r="46.9" pathLength="1" />
            <g className="landing-orbit"><circle cx="50" cy="0.9" r="0.9" /></g>
            <g className="landing-orbit landing-orbit-inner"><circle cx="50" cy="3.2" r="0.75" /></g>
          </svg>
        </div>
        <img src="/landing-signer.webp" width="1100" height="987" alt={t("Signer with one hand raised and the other over his chest")} fetchpriority="high" />
      </div>
      <div className="landing-translation">
        <Greeting greeting={GREETINGS[0]} onPlay={playGreeting} playing={playingLanguage === "en"} t={t} />
        <div className="landing-exchange" aria-hidden="true">
          <span><ArrowRightLeft /></span>
        </div>
        <Greeting greeting={GREETINGS[1]} onPlay={playGreeting} playing={playingLanguage === "ur"} t={t} />
      </div>
    </div>
  );
}

export default function Landing() {
  const { settings, update, t } = useSettings();
  const { user } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeSection, setActiveSection] = useState("");
  const menuButton = useRef(null);
  const header = useRef(null);
  const page = useRef(null);
  const startPath = user ? "/app" : "/register";
  const startLabel = t(user ? "dashboard" : "Get started");
  const textToSign = user
    ? { to: "/app/text-to-sign" }
    : { to: "/login", state: { from: "/app/text-to-sign" } };

  useLandingReveals(page, settings.reducedMotion);
  useActiveLandingSection(page, header, landingLinks, setActiveSection);

  useEffect(() => {
    const mobile = window.matchMedia("(max-width: 920px)");
    function closeMenu() { setMenuOpen(false); }
    mobile.addEventListener("change", closeMenu);
    return () => mobile.removeEventListener("change", closeMenu);
  }, []);

  return (
    <div className="landing-page" ref={page}>
      <DevBanner />
      <a className="skip-link" href="#landing-main">{t("Skip to content")}</a>
      <nav ref={header} className="landing-header" aria-label={t("mainMenu")} onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setMenuOpen(false);
      }} onKeyDown={(event) => {
        if (menuOpen && event.key === "Escape") {
          setMenuOpen(false);
          menuButton.current?.focus();
        }
      }}>
        <div className="landing-frame landing-header-inner">
          <Link to="/" className="brand"><BrandMark light size={32} /> <span className="brand-name">SignSpeakPK</span></Link>
          <ul id="landing-section-links" className="landing-section-links" data-open={menuOpen}>
            {landingLinks.map(([id, label]) => (
              <li key={id}><a href={`#${id}`} aria-current={activeSection === id ? "location" : undefined}
                onClick={() => {
                  if (menuOpen) document.getElementById(id)?.focus({ preventScroll: true });
                  setMenuOpen(false);
                }}>{t(label)}</a></li>
            ))}
          </ul>
          <div className="landing-header-actions">
            <LanguageSelector compact label={t("interfaceLanguage")} value={settings.uiLanguage} onChange={(v) => update({ uiLanguage: v })} />
            {!user && <Link className="btn landing-sign-in" to="/login">{t("signIn")}</Link>}
            <button ref={menuButton} className="icon-btn landing-menu-toggle" type="button" aria-expanded={menuOpen}
              aria-controls="landing-section-links" aria-label={t(menuOpen ? "Close menu" : "Open menu")}
              onClick={() => {
                setMenuOpen(!menuOpen);
                if (!menuOpen) requestAnimationFrame(() => header.current?.querySelector("#landing-section-links a")?.focus());
              }}>
              {menuOpen ? <X size={21} aria-hidden="true" /> : <Menu size={21} aria-hidden="true" />}
            </button>
          </div>
        </div>
      </nav>
      <main id="landing-main" className="motion-page" tabIndex={-1}>
        <header className="landing-frame landing-intro">
          <div className="landing-copy">
            <p className="landing-eyebrow">{t("Pakistani Sign Language")}</p>
            <h1>{t("One conversation,")} <span>{t("both ways.")}</span></h1>
            <p className="landing-description">{t("Translate supported signs into Urdu or English, or watch an avatar sign selected phrases.")}</p>
            <div className="landing-hero-actions">
              <Link className="btn landing-start" to={startPath}>
                {startLabel}
                <ArrowRight className="flip-rtl" aria-hidden="true" />
              </Link>
              <a href="#how-it-works">{t("How it works")}<ArrowDown size={17} aria-hidden="true" /></a>
            </div>
          </div>
          <LandingComposition />
        </header>
        <LandingSections t={t} startPath={startPath} startLabel={startLabel} textToSign={textToSign} language={settings.uiLanguage} />
      </main>
      <footer className="landing-footer">
        <div className="landing-frame landing-footer-inner" data-landing-reveal data-landing-enter>
          <div className="landing-footer-brand">
            <Link to="/" className="brand"><BrandMark light size={30} /> <span className="brand-name">SignSpeakPK</span></Link>
            <p>{t("Pakistani Sign Language, Urdu and English.")}</p>
          </div>
          <nav className="landing-footer-links" aria-label={t("Footer navigation")}>
            <div>
              <h2>{t("Product")}</h2>
              <a href="#features">{t("Features")}</a>
              <Link {...textToSign}>{t("textToSign")}</Link>
            </div>
            <div>
              <h2>{t("Resources")}</h2>
              <a href="#how-it-works">{t("How it works")}</a>
              <a href="#faq">{t("FAQ")}</a>
            </div>
            <div>
              <h2>{t("Preferences")}</h2>
              <a href="#accessibility">{t("Accessibility")}</a>
              <a href="#privacy">{t("Privacy")}</a>
            </div>
          </nav>
          <p className="landing-footer-university">{t("university")}</p>
        </div>
      </footer>
    </div>
  );
}
