// Settings (SRS FR 17, FR 36, FR 37, FR 47, UI 08): language, devices, speech, accessibility, privacy.
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Languages, Headphones, Accessibility, ShieldCheck, RotateCcw, Play, Trash2, ChevronDown, UserRound, ArrowUpRight } from "lucide-react";
import LanguageSelector from "../components/LanguageSelector.jsx";
import { Switch, Segmented } from "../components/FormControls.jsx";
import { Alert } from "../components/Feedback.jsx";
import Modal from "../components/Modal.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { useToast } from "../contexts/ToastContext.jsx";
import { useMediaDevices, mediaSupported } from "../hooks/useMediaDevices.js";
import { speechSynthesisSupported, voicesForLanguage, speakWithBrowser } from "../services/speechService.js";
import { devClearAll } from "../services/devStore.js";
import { DEV_MOCKS } from "../config/api.js";
import "../styles/settings.css";

const SECTIONS = [
  { id: "language", title: "language", icon: Languages },
  { id: "accessibility", title: "accessibilitySettings", icon: Accessibility },
  { id: "devices", title: "Devices and audio", icon: Headphones },
  { id: "privacy", title: "privacySettings", icon: ShieldCheck },
];

function getSection(id) {
  return document.getElementById(`settings-${id}`);
}

function useSectionNavigation(reducedMotion) {
  const [active, setActive] = useState(SECTIONS[0].id);
  const pending = useRef(0);
  const frame = useRef(0);
  const clearPending = useCallback(() => {
    window.clearTimeout(pending.current);
    pending.current = 0;
  }, []);

  const goTo = useCallback((id, focus = true) => {
    const section = getSection(id);
    if (!section) return;
    if (section instanceof HTMLDetailsElement) section.open = true;
    if (focus) section.querySelector("summary, h2")?.focus({ preventScroll: true });
    setActive(id);
    clearPending();
    pending.current = window.setTimeout(clearPending, 700);
    window.cancelAnimationFrame(frame.current);
    frame.current = window.requestAnimationFrame(() => {
      const reduce = reducedMotion || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      section.scrollIntoView({ block: "start", behavior: reduce ? "instant" : "smooth" });
    });
  }, [clearPending, reducedMotion]);

  useEffect(() => {
    let readFrame = 0;
    const onScroll = () => {
      if (pending.current || readFrame) return;
      readFrame = window.requestAnimationFrame(() => {
        readFrame = 0;
        const activationLine = Math.min(144, window.innerHeight / 4);
        const atEnd = window.scrollY > 0 && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
        let current = SECTIONS[0].id;
        for (const { id } of SECTIONS) {
          const top = getSection(id)?.getBoundingClientRect().top;
          if (top !== undefined && top < (atEnd ? window.innerHeight : activationLine)) current = id;
        }
        setActive(current);
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("scrollend", clearPending);
    window.addEventListener("wheel", clearPending, { passive: true });
    window.addEventListener("touchmove", clearPending, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("scrollend", clearPending);
      window.removeEventListener("wheel", clearPending);
      window.removeEventListener("touchmove", clearPending);
      window.cancelAnimationFrame(readFrame);
      window.cancelAnimationFrame(frame.current);
      clearPending();
    };
  }, [clearPending]);

  return { active, goTo };
}

function Row({ label, hint, children }) {
  return (
    <div className="setting-row">
      <div><span className="label">{label}</span>{hint && <small className="muted">{hint}</small>}</div>
      <div>{children}</div>
    </div>
  );
}

function Section({ item: { id, icon: Icon, title }, t, children, collapsible = false }) {
  const heading = <><Icon size={23} aria-hidden="true" />{t(title)}</>;
  const sectionId = `settings-${id}`;
  if (collapsible) return (
    <details id={sectionId} className="settings-section">
      <summary><h2>{heading}<ChevronDown size={17} className="recognition-chevron" aria-hidden="true" /></h2></summary>
      <div className="settings-details">{children}</div>
    </details>
  );
  return (
    <section id={sectionId} className="settings-section" aria-labelledby={sectionId + "-heading"}>
      <h2 id={sectionId + "-heading"} tabIndex={-1}>{heading}</h2>
      {children}
    </section>
  );
}

export default function Settings() {
  const { settings, consents, sentenceConsentService, speechProvider, setConsent, update, reset, t } = useSettings();
  const { active, goTo } = useSectionNavigation(settings.reducedMotion);
  const { notify } = useToast();
  const { cameras, microphones, refresh, error: deviceError } = useMediaDevices();
  const [voices, setVoices] = useState([]);
  const [confirmDev, setConfirmDev] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [saveStatus, setSaveStatus] = useState("");
  const [checkingDevices, setCheckingDevices] = useState(false);
  const deviceCheck = useRef(null);
  const saveVersion = useRef(0);
  const persist = async (pending) => {
    const current = ++saveVersion.current;
    setSaveStatus("Saving settings");
    try {
      const result = await pending;
      if (current === saveVersion.current) setSaveStatus(result === false ? "Settings could not be saved" : "Settings saved");
    } catch (err) {
      if (current === saveVersion.current) setSaveStatus("Settings could not be saved");
      notify(t(err.message), "error");
    }
  };
  const save = (patch) => persist(update(patch));
  const ttsOk = speechSynthesisSupported();

  useEffect(() => {
    if (!ttsOk) return;
    const load = () => setVoices(voicesForLanguage(settings.outputLanguage));
    load();
    window.speechSynthesis.addEventListener?.("voiceschanged", load);
    return () => window.speechSynthesis.removeEventListener?.("voiceschanged", load);
  }, [settings.outputLanguage, ttsOk]);

  const testVoice = async () => {
    const sample = settings.outputLanguage === "ur" ? "السلام علیکم، یہ آواز کی جانچ ہے۔" : "Hello, this is a speech test.";
    const ok = await speakWithBrowser(sample, settings.outputLanguage, { rate: settings.speechRate, voiceURI: settings.voiceURI });
    if (!ok) notify(settings.outputLanguage === "ur" ? t("No Urdu voice is installed in this browser.") : t("Speech output is not available in this browser."), "warning", 6000);
  };

  useEffect(() => {
    const invalidate = () => { deviceCheck.current = null; setCheckingDevices(false); };
    window.addEventListener("pagehide", invalidate);
    return () => {
      window.removeEventListener("pagehide", invalidate);
      deviceCheck.current = null;
    };
  }, []);

  const askDevices = async () => {
    if (deviceCheck.current) return;
    const request = {};
    deviceCheck.current = request;
    setCheckingDevices(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      stream.getTracks().forEach(track => track.stop());
      if (deviceCheck.current === request) refresh();
    } catch {
      if (deviceCheck.current === request) notify(t("Permission was not granted, so device names cannot be shown."), "error");
    } finally {
      if (deviceCheck.current === request) {
        deviceCheck.current = null;
        setCheckingDevices(false);
      }
    }
  };

  const clearDev = () => { devClearAll(); sessionStorage.removeItem("ssp.mockUser"); localStorage.removeItem("ssp.mockUser"); localStorage.removeItem("ssp.remember"); setConfirmDev(false); notify(t("Development data cleared. Sign in again."), "success"); setTimeout(() => window.location.assign("/login"), 800); };
  const hasLabels = [...cameras, ...microphones].some((d) => d.label);

  return (
    <div className="settings-page">
      <div className="page-head">
        <div>
          <h1>{t("Account preferences")}</h1><p>{t("Manage your language, accessibility, devices and privacy.")}</p>
          <p className="settings-status muted" role="status">{saveStatus && t(saveStatus)}</p>
        </div>
        <button className="btn btn-secondary" onClick={() => setConfirmReset(true)}><RotateCcw size={18} aria-hidden="true" />{t("restoreDefaults")}</button>
      </div>

      <div className="card settings-panel">
        <nav className="settings-nav" aria-label={t("On this page")}>
          <div className="settings-nav-inner">
            <p className="settings-nav-label">{t("On this page")}</p>
            <div className="settings-nav-links">
              {SECTIONS.map(({ id, title, icon: Icon }) => (
                <a key={id} href={`#settings-${id}`} aria-current={active === id ? "location" : undefined}
                  onClick={(event) => {
                    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                    event.preventDefault();
                    goTo(id);
                  }}>
                  <Icon size={19} aria-hidden="true" />{t(title)}
                </a>
              ))}
            </div>
            <select className="select settings-nav-select" aria-label={t("On this page")}
              value={active} onChange={(event) => goTo(event.target.value, false)}>
              {SECTIONS.map(({ id, title }) => <option key={id} value={id}>{t(title)}</option>)}
            </select>
            <Link className="settings-profile-link" to="/app/profile">
              <UserRound size={19} aria-hidden="true" />{t("Edit profile")}<ArrowUpRight size={14} aria-hidden="true" />
            </Link>
          </div>
        </nav>
        <div className="settings-sections">
          <Section item={SECTIONS[0]} t={t}>
            <Row label={t("interfaceLanguage")} hint={t("Urdu switches the layout to right to left.")}><LanguageSelector compact label={t("interfaceLanguage")} value={settings.uiLanguage} onChange={(v) => save({ uiLanguage: v })} /></Row>
            <Row label={t("Translation output")} hint={t("For recognized text and speech.")}><LanguageSelector compact label={t("Translation output")} value={settings.outputLanguage} onChange={(v) => save({ outputLanguage: v, voiceURI: "" })} /></Row>
          </Section>

          <Section item={SECTIONS[1]} t={t}>
            <Row label={t("textSize")}>
              <Segmented value={String(settings.fontScale)} onChange={(v) => save({ fontScale: Number(v) })} label={t("textSize")} options={[{ value: "0.9", label: t("Small") }, { value: "1", label: t("Normal") }, { value: "1.15", label: t("Large") }, { value: "1.3", label: t("Larger") }]} />
            </Row>
            <Row label={t("highContrastSettings")}><Switch label={t("highContrastSettings")} checked={settings.highContrast} onChange={(v) => save({ highContrast: v })} /></Row>
            <Row label={t("reduceMotionSettings")} hint={t("Turns off animations and transitions.")}><Switch label={t("reduceMotionSettings")} checked={settings.reducedMotion} onChange={(v) => save({ reducedMotion: v })} /></Row>
          </Section>

          <Section item={SECTIONS[2]} t={t} collapsible>
            <p className="muted">{t("accountSettingsIntro")}</p>
            <div className="settings-subsection">
              <h3>{t("cameraAndMic")}</h3>
              {!mediaSupported() && <Alert type="error">{t("This browser does not support camera and microphone access.")}</Alert>}
              {deviceError && <Alert type="warning">{deviceError}</Alert>}
              {!hasLabels && mediaSupported() && <Alert type="info" action={<button className="btn btn-secondary btn-sm" disabled={checkingDevices} onClick={askDevices}>{t("Allow access")}</button>}>{t("Device names are shown after you allow camera and microphone access.")}</Alert>}
              {checkingDevices && <p role="status">{t("Checking camera and microphone access")}</p>}
              <Row label={t("camera")}>
                <select className="select" value={settings.cameraId} onChange={(e) => save({ cameraId: e.target.value })} aria-label={t("camera")}>
                  <option value="">{t("defaultCamera")}</option>
                  {cameras.map((c, i) => <option key={c.deviceId || i} value={c.deviceId}>{c.label || `${t("camera")} ${new Intl.NumberFormat(settings.uiLanguage).format(i + 1)}`}</option>)}
                </select>
              </Row>
              <Row label={t("microphone")}>
                <select className="select" value={settings.micId} onChange={(e) => save({ micId: e.target.value })} aria-label={t("microphone")}>
                  <option value="">{t("defaultMic")}</option>
                  {microphones.map((m, i) => <option key={m.deviceId || i} value={m.deviceId}>{m.label || `${t("microphone")} ${new Intl.NumberFormat(settings.uiLanguage).format(i + 1)}`}</option>)}
                </select>
              </Row>
            </div>
            <div className="settings-subsection">
              <h3>{t("speechOutput")}</h3>
              {speechProvider === "mms" && <p className="muted">{t("localSpeechNotice")}</p>}
              <Row label={t("enableSpeech")} hint={t("Off by default.")}><Switch label={t("enableSpeech")} checked={settings.speechEnabled} onChange={(v) => save({ speechEnabled: v })} /></Row>
              {speechProvider === "azure" && <Row label={t("urduCloudVoice")}>
                <select className="select" aria-label={t("urduCloudVoice")} value={settings.speechVoice}
                  onChange={(e) => save({ speechVoice: e.target.value })}>
                  <option value="default">{t("defaultVoice")}</option><option value="uzma">Uzma</option><option value="asad">Asad</option>
                </select>
              </Row>}
              <Row label={t("speechRate")} hint={<bdi>{new Intl.NumberFormat(settings.uiLanguage, { maximumFractionDigits: 1 }).format(settings.speechRate)}×</bdi>}>
                <input type="range" min="0.6" max="1.6" step="0.1" value={settings.speechRate} onChange={(e) => save({ speechRate: Number(e.target.value) })} aria-label={t("speechRate")} className="setting-range" />
              </Row>
              <Row label={t("Voice")} hint={settings.outputLanguage === "ur" && ttsOk && !voices.length ? t("No Urdu voice is installed in this browser.") : undefined}>
                <div className="settings-voice-controls">
                  <select className="select" value={settings.voiceURI} onChange={(e) => save({ voiceURI: e.target.value })} disabled={!voices.length} aria-label={t("Voice")}>
                    <option value="">{t("Automatic")}</option>
                    {voices.map((v) => <option key={v.voiceURI} value={v.voiceURI}>{v.name}</option>)}
                  </select>
                  <button className="btn btn-secondary btn-sm" onClick={testVoice} disabled={!ttsOk}><Play size={14} />{t("Test")}</button>
                </div>
              </Row>
            </div>
          </Section>

          <Section item={SECTIONS[3]} t={t} collapsible>
            <Row label={t("saveTranslationHistory")} hint={t("historyTextOnly")}><Switch label={t("saveTranslationHistory")} checked={settings.saveHistory} onChange={(v) => save({ saveHistory: v })} /></Row>
            {[sentenceConsentService, speechProvider === "azure" && "speech", "browserStt"].filter(Boolean).map(service => {
              const ai = service === "sentence" || service === "sentenceGroq" || service === "groq";
              const label = t(ai ? "External AI sentence generation" : `consent_${service}`);
              const hint = ai ? t(service === "sentence" ? "OpenAI receives the recognized sign labels to draft a sentence." : "Groq receives the recognized sign labels to draft a sentence.") : undefined;
              return (
                <Row key={service} label={label} hint={hint}>
                  <select className="select" aria-label={label} value={String(consents[service] ?? null)}
                    onChange={e => persist(setConsent(service, JSON.parse(e.target.value)))}>
                    <option value="null">{t("askFirst")}</option><option value="true">{t("allow")}</option><option value="false">{t("decline")}</option>
                  </select>
                </Row>
              );
            })}
            <Row label={t("Translation history")}><Link className="btn btn-ghost btn-sm" to="/app/history">{t("manageHistory")}</Link></Row>
            {DEV_MOCKS && (
              <Row label={t("Development data")} hint={t("Removes mock accounts, history and feedback stored in this browser.")}>
                <button className="btn btn-danger btn-sm" onClick={() => setConfirmDev(true)}><Trash2 size={14} />{t("clear")}</button>
              </Row>
            )}
          </Section>
        </div>
      </div>

      <Modal open={confirmReset} title={t("restoreDefaults")} onClose={() => setConfirmReset(false)}
        actions={<><button className="btn btn-secondary" onClick={() => setConfirmReset(false)}>{t("cancel")}</button>
          <button className="btn btn-primary" onClick={() => { setConfirmReset(false); void persist(reset()); }}>{t("restoreDefaults")}</button></>}>
        <p>{t("Restore the default language, device, speech, accessibility and history preferences?")}</p>
      </Modal>
      <Modal open={confirmDev} title={t("Clear development data?")} onClose={() => setConfirmDev(false)}
        actions={<><button className="btn btn-secondary" onClick={() => setConfirmDev(false)}>{t("cancel")}</button><button className="btn btn-danger" onClick={clearDev}>{t("clear")}</button></>}>
        <p style={{ margin: 0 }}>{t("Mock history, feedback and accounts stored in this browser will be removed. The seeded administrator remains. You will be signed out.")}</p>
      </Modal>
    </div>
  );
}
