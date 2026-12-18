// Settings (SRS FR 17, FR 36, FR 37, FR 47, UI 08): language, devices, speech, accessibility, privacy.
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Languages, Camera, Volume2, Accessibility, ShieldCheck, UserRound, RotateCcw, Play, Trash2 } from "lucide-react";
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

function Section({ icon: Icon, title, children }) {
  return (
    <section className="card">
      <div className="card-head"><h2 className="row" style={{ gap: 10 }}><Icon size={20} color="var(--blue)" aria-hidden="true" />{title}</h2></div>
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
    if (!ok) notify(settings.outputLanguage === "ur" ? "No Urdu voice is installed in this browser. Urdu speech will use the backend provider once it is connected." : t("Speech output is not available in this browser."), "warning", 6000);
  };

  const askDevices = async () => {
    try { const s = await navigator.mediaDevices.getUserMedia({ video: true, audio: true }); s.getTracks().forEach((tr) => tr.stop()); refresh(); }
    catch { notify(t("Permission was not granted, so device names cannot be shown."), "error"); }
  };

  const clearDev = () => { devClearAll(); sessionStorage.removeItem("ssp.mockUser"); setConfirmDev(false); notify("Development data cleared. Sign in again.", "success"); setTimeout(() => window.location.assign("/login"), 800); };
  const hasLabels = [...cameras, ...microphones].some((d) => d.label);

  return (
    <div className="stack" style={{ gap: 20, maxWidth: 900 }}>
      <div className="page-head">
        <div><h1>{t("settings")}</h1><p>{t("accountSettingsIntro")}</p></div>
        <button className="btn btn-secondary" onClick={() => reset().then((saved) => { if (saved) notify(t("saved"), "success"); })}><RotateCcw size={18} />{t("restoreDefaults")}</button>
      </div>

      <Section icon={Languages} title={t("language")}>
        <Row label={t("interfaceLanguage")} hint={t("Urdu switches the layout to right to left.")}><LanguageSelector compact value={settings.uiLanguage} onChange={(v) => update({ uiLanguage: v })} /></Row>
        <Row label={t("translationLanguage")} hint={t("Language of recognized text and speech output.")}><LanguageSelector compact value={settings.outputLanguage} onChange={(v) => update({ outputLanguage: v, voiceURI: "" })} /></Row>
      </Section>

      <Section icon={Camera} title={t("cameraAndMic")}>
        {!mediaSupported() && <Alert type="error">{t("This browser does not support camera and microphone access.")}</Alert>}
        {deviceError && <Alert type="warning">{deviceError}</Alert>}
        {!hasLabels && mediaSupported() && <Alert type="info" action={<button className="btn btn-secondary btn-sm" onClick={askDevices}>{t("Allow access")}</button>}>{t("Device names are shown after you allow camera and microphone access.")}</Alert>}
        <Row label={t("camera")}>
          <select className="select" style={{ width: 260 }} value={settings.cameraId} onChange={(e) => update({ cameraId: e.target.value })} aria-label={t("camera")}>
            <option value="">{t("defaultCamera")}</option>
            {cameras.map((c, i) => <option key={c.deviceId || i} value={c.deviceId}>{c.label || `Camera ${i + 1}`}</option>)}
          </select>
        </Row>
        <Row label={t("microphone")}>
          <select className="select" style={{ width: 260 }} value={settings.micId} onChange={(e) => update({ micId: e.target.value })} aria-label={t("microphone")}>
            <option value="">{t("defaultMic")}</option>
            {microphones.map((m, i) => <option key={m.deviceId || i} value={m.deviceId}>{m.label || `Microphone ${i + 1}`}</option>)}
          </select>
        </Row>
      </Section>

      <Section icon={Volume2} title={t("speechOutput")}>
        {speechProvider === "mms" && <p className="muted">{t("localSpeechNotice")}</p>}
        <Row label={t("enableSpeech")} hint={t("Off by default.")}><Switch label={t("enableSpeech")} checked={settings.speechEnabled} onChange={(v) => update({ speechEnabled: v })} /></Row>
        {speechProvider === "azure" && <Row label={t("urduCloudVoice")}>
          <select className="select" aria-label={t("urduCloudVoice")} value={settings.speechVoice}
            onChange={(e) => update({ speechVoice: e.target.value })}>
            <option value="default">{t("defaultVoice")}</option><option value="uzma">Uzma</option><option value="asad">Asad</option>
          </select>
        </Row>}
        <Row label={t("speechRate")} hint={`${settings.speechRate.toFixed(1)}x`}>
          <input type="range" min="0.6" max="1.6" step="0.1" value={settings.speechRate} onChange={(e) => update({ speechRate: Number(e.target.value) })} aria-label={t("speechRate")} style={{ width: 200 }} />
        </Row>
        <Row label={t("Voice")} hint={settings.outputLanguage === "ur" && ttsOk && !voices.length ? t("No Urdu voice is installed in this browser.") : undefined}>
          <div className="row">
            <select className="select" style={{ width: 220 }} value={settings.voiceURI} onChange={(e) => update({ voiceURI: e.target.value })} disabled={!voices.length} aria-label={t("Voice")}>
              <option value="">{t("Automatic")}</option>
              {voices.map((v) => <option key={v.voiceURI} value={v.voiceURI}>{v.name}</option>)}
            </select>
            <button className="btn btn-secondary btn-sm" onClick={testVoice} disabled={!ttsOk}><Play size={14} />{t("Test")}</button>
          </div>
        </Row>
      </Section>

      <Section icon={Accessibility} title={t("accessibilitySettings")}>
        <Row label={t("textSize")}>
          <Segmented value={String(settings.fontScale)} onChange={(v) => update({ fontScale: Number(v) })} label={t("textSize")} options={[{ value: "0.9", label: "Small" }, { value: "1", label: "Normal" }, { value: "1.15", label: "Large" }, { value: "1.3", label: "Larger" }]} />
        </Row>
        <Row label={t("highContrastSettings")}><Switch label={t("highContrastSettings")} checked={settings.highContrast} onChange={(v) => update({ highContrast: v })} /></Row>
        <Row label={t("reduceMotionSettings")} hint={t("Turns off animations and transitions.")}><Switch label={t("reduceMotionSettings")} checked={settings.reducedMotion} onChange={(v) => update({ reducedMotion: v })} /></Row>
      </Section>

      <Section icon={ShieldCheck} title={t("privacySettings")}>
        <Row label={t("saveTranslationHistory")} hint={t("historyTextOnly")}><Switch label={t("saveTranslationHistory")} checked={settings.saveHistory} onChange={(v) => update({ saveHistory: v })} /></Row>
        {[sentenceConsentService, speechProvider === "azure" && "speech", "browserStt"].filter(Boolean).map((service) => (
          <Row key={service} label={t(`consent_${service}`)}>
            <select className="select" aria-label={t(`consent_${service}`)}
              value={String(consents[service] ?? null)}
              onChange={(e) => setConsent(service, JSON.parse(e.target.value)).catch((err) => notify(t(err.message), "error"))}>
              <option value="null">{t("askFirst")}</option><option value="true">{t("allow")}</option>
              <option value="false">{t("decline")}</option>
            </select>
          </Row>
        ))}
        <Row label={t("Translation history")}><Link className="btn btn-ghost btn-sm" to="/app/history">{t("manageHistory")}</Link></Row>
        {DEV_MOCKS && (
          <Row label="Development data" hint="Removes mock accounts, history and feedback stored in this browser.">
            <button className="btn btn-danger btn-sm" onClick={() => setConfirmDev(true)}><Trash2 size={14} />Clear</button>
          </Row>
        )}
      </Section>

      <Section icon={UserRound} title={t("profile")}>
        <Row label={t("Name and communication profile")}><Link className="btn btn-ghost btn-sm" to="/app/profile">{t("Edit profile")}</Link></Row>
        <Row label={t("changePassword")}><Link className="btn btn-ghost btn-sm" to="/app/change-password">{t("changePassword")}</Link></Row>
      </Section>

      <Modal open={confirmDev} title="Clear development data?" onClose={() => setConfirmDev(false)}
        actions={<><button className="btn btn-secondary" onClick={() => setConfirmDev(false)}>{t("cancel")}</button><button className="btn btn-danger" onClick={clearDev}>Clear</button></>}>
        <p style={{ margin: 0 }}>All mock accounts except the seeded admin, plus history and feedback in this browser, will be removed and you will be signed out.</p>
      </Modal>
    </div>
  );
}
