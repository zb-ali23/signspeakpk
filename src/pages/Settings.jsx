// Settings (SRS FR 17, FR 36, FR 37, FR 47, UI 08): language, devices, speech, accessibility, privacy.
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Languages, Camera, Volume2, Accessibility, ShieldCheck, RotateCcw, Play, Trash2, ChevronDown } from "lucide-react";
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

function Row({ label, hint, children }) {
  return (
    <div className="setting-row">
      <div><span className="label">{label}</span>{hint && <small className="muted">{hint}</small>}</div>
      <div>{children}</div>
    </div>
  );
}

function Section({ icon: Icon, title, children, collapsible = false }) {
  const heading = <><Icon size={20} aria-hidden="true" />{title}</>;
  if (collapsible) return <details className="card setting-section"><summary>{heading}<ChevronDown size={16} className="recognition-chevron" aria-hidden="true" /></summary>{children}</details>;
  return (
    <section className="card setting-section">
      <div className="card-head"><h2 className="row">{heading}</h2></div>
      {children}
    </section>
  );
}

export default function Settings() {
  const { settings, consents, sentenceConsentService, speechProvider, setConsent, update, reset, t } = useSettings();
  const { notify } = useToast();
  const { cameras, microphones, refresh, error: deviceError } = useMediaDevices();
  const [voices, setVoices] = useState([]);
  const [confirmDev, setConfirmDev] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [saveStatus, setSaveStatus] = useState("");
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

  const askDevices = async () => {
    try { const s = await navigator.mediaDevices.getUserMedia({ video: true, audio: true }); s.getTracks().forEach((tr) => tr.stop()); refresh(); }
    catch { notify(t("Permission was not granted, so device names cannot be shown."), "error"); }
  };

  const clearDev = () => { devClearAll(); sessionStorage.removeItem("ssp.mockUser"); localStorage.removeItem("ssp.mockUser"); localStorage.removeItem("ssp.remember"); setConfirmDev(false); notify(t("Development data cleared. Sign in again."), "success"); setTimeout(() => window.location.assign("/login"), 800); };
  const hasLabels = [...cameras, ...microphones].some((d) => d.label);

  return (
    <div className="stack" style={{ gap: 20, maxWidth: 900 }}>
      <div className="page-head">
        <div>
          <h1>{t("settings")}</h1><p>{t("accountSettingsIntro")}</p>
          <p className="settings-status muted" role="status">{saveStatus && t(saveStatus)}</p>
        </div>
        <button className="btn btn-secondary" onClick={() => setConfirmReset(true)}><RotateCcw size={18} aria-hidden="true" />{t("restoreDefaults")}</button>
      </div>

      <Section icon={Languages} title={t("language")}>
        <Row label={t("interfaceLanguage")} hint={t("Urdu switches the layout to right to left.")}><LanguageSelector compact label={t("interfaceLanguage")} value={settings.uiLanguage} onChange={(v) => save({ uiLanguage: v })} /></Row>
        <Row label={t("translationLanguage")} hint={t("Language of recognized text and speech output.")}><LanguageSelector compact label={t("translationLanguage")} value={settings.outputLanguage} onChange={(v) => save({ outputLanguage: v, voiceURI: "" })} /></Row>
      </Section>

      <div className="settings-devices">
        <Section collapsible icon={Camera} title={t("cameraAndMic")}>
          {!mediaSupported() && <Alert type="error">{t("This browser does not support camera and microphone access.")}</Alert>}
          {deviceError && <Alert type="warning">{deviceError}</Alert>}
          {!hasLabels && mediaSupported() && <Alert type="info" action={<button className="btn btn-secondary btn-sm" onClick={askDevices}>{t("Allow access")}</button>}>{t("Device names are shown after you allow camera and microphone access.")}</Alert>}
          <Row label={t("camera")}>
            <select className="select" style={{ width: 260 }} value={settings.cameraId} onChange={(e) => save({ cameraId: e.target.value })} aria-label={t("camera")}>
              <option value="">{t("defaultCamera")}</option>
              {cameras.map((c, i) => <option key={c.deviceId || i} value={c.deviceId}>{c.label || `${t("camera")} ${new Intl.NumberFormat(settings.uiLanguage).format(i + 1)}`}</option>)}
            </select>
          </Row>
          <Row label={t("microphone")}>
            <select className="select" style={{ width: 260 }} value={settings.micId} onChange={(e) => save({ micId: e.target.value })} aria-label={t("microphone")}>
              <option value="">{t("defaultMic")}</option>
              {microphones.map((m, i) => <option key={m.deviceId || i} value={m.deviceId}>{m.label || `${t("microphone")} ${new Intl.NumberFormat(settings.uiLanguage).format(i + 1)}`}</option>)}
            </select>
          </Row>
        </Section>

        <Section collapsible icon={Volume2} title={t("speechOutput")}>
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
            <div className="row">
              <select className="select" style={{ width: 220 }} value={settings.voiceURI} onChange={(e) => save({ voiceURI: e.target.value })} disabled={!voices.length} aria-label={t("Voice")}>
                <option value="">{t("Automatic")}</option>
                {voices.map((v) => <option key={v.voiceURI} value={v.voiceURI}>{v.name}</option>)}
              </select>
              <button className="btn btn-secondary btn-sm" onClick={testVoice} disabled={!ttsOk}><Play size={14} />{t("Test")}</button>
            </div>
          </Row>
        </Section>
      </div>

      <Section icon={Accessibility} title={t("accessibilitySettings")}>
        <Row label={t("textSize")}>
          <Segmented value={String(settings.fontScale)} onChange={(v) => save({ fontScale: Number(v) })} label={t("textSize")} options={[{ value: "0.9", label: t("Small") }, { value: "1", label: t("Normal") }, { value: "1.15", label: t("Large") }, { value: "1.3", label: t("Larger") }]} />
        </Row>
        <Row label={t("highContrastSettings")}><Switch label={t("highContrastSettings")} checked={settings.highContrast} onChange={(v) => save({ highContrast: v })} /></Row>
        <Row label={t("reduceMotionSettings")} hint={t("Turns off animations and transitions.")}><Switch label={t("reduceMotionSettings")} checked={settings.reducedMotion} onChange={(v) => save({ reducedMotion: v })} /></Row>
      </Section>

      <Section icon={ShieldCheck} title={t("privacySettings")}>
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

      <Link className="btn btn-secondary" to="/app/profile">{t("Edit profile")}</Link>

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
