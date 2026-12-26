// Voice to PSL avatar (SRS FR 20 to FR 23, FR 47). One spoken utterance is transcribed, shown for
// review and editing, then sent through the same text to sign translation as typed input.
import { useEffect, useRef, useState } from "react";
import { Languages, Eraser, Loader2, Mic } from "lucide-react";
import LanguageSelector from "../components/LanguageSelector.jsx";
import VoiceControls from "../components/VoiceControls.jsx";
import PslAvatarViewer from "../components/PslAvatarViewer.jsx";
import { Alert } from "../components/Feedback.jsx";
import { StateBadge } from "../components/StatusBadge.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { useSpeechRecognition } from "../hooks/useSpeechRecognition.js";
import { useCloudConsent } from "../hooks/useCloudConsent.jsx";
import { isUrdu } from "../utils/text.js";
import { SignSequence, TranslationStatus, TranslationExamples, useTextTranslation, MAX_INPUT } from "./TextToSign.jsx";
import "../styles/voice-to-sign.css";

export default function VoiceToSign() {
  const { settings, update, t } = useSettings();
  const [lang, setLang] = useState(settings.outputLanguage);
  const speech = useSpeechRecognition();
  const { requestConsent, consentDialog, consent } = useCloudConsent();
  const tr = useTextTranslation();
  const [micPermission, setMicPermission] = useState("unknown");
  const captureVersion = useRef(0);
  const cancelCapture = speech.cancel;
  useEffect(() => {
    const invalidate = () => { captureVersion.current++; };
    window.addEventListener("pagehide", invalidate);
    return () => {
      window.removeEventListener("pagehide", invalidate);
      invalidate();
    };
  }, []);
  useEffect(() => {
    if (micPermission === "denied" || consent === false) cancelCapture();
  }, [cancelCapture, micPermission, consent]);

  useEffect(() => {
    let permission;
    let active = true;
    navigator.permissions?.query({ name: "microphone" }).then((p) => {
      if (!active) return;
      permission = p;
      setMicPermission(p.state);
      p.onchange = () => setMicPermission(p.state);
    }).catch(() => {});
    return () => {
      active = false;
      if (permission) permission.onchange = null;
    };
  }, []);

  const start = async () => {
    // Browser speech recognition may send audio to the browser vendor's online service, so ask first (FR 47).
    const version = captureVersion.current;
    const ok = await requestConsent(t("browserSttNotice"));
    if (!ok || version !== captureVersion.current || micPermission === "denied") return;
    tr.reset();
    speech.start(lang);
  };

  const translate = async () => {
    const text = speech.transcript.trim();
    if (!text) return;
    await tr.run(text, lang, "voiceToSign");
  };

  const clear = () => { speech.setTranscript(""); tr.reset(); };
  const captureActive = speech.phase !== "idle";
  const voiceStatus =
    micPermission === "denied" || speech.error === "permissionDenied" ? ["red", "Microphone blocked"] :
    speech.error ? ["red", "Error"] :
    !speech.supported ? ["gray", "Unavailable"] :
    speech.phase === "processing" ? ["blue", "Processing speech"] :
    speech.phase === "listening" ? ["red", "Listening"] : null;

  return (
    <div className="text-sign-page voice-sign-page">
      {consentDialog}
      <header className="text-sign-heading">
        <div>
          <h1>{t("Translate speech into signs")}</h1>
          <p>{t("Speak a short sentence, then review your transcript before translating.")}</p>
        </div>
      </header>

      <div className="text-sign-panels">
        <div className="card text-sign-message voice-sign-message">
          <div className="text-sign-card-head">
            <h2><Mic size={22} aria-hidden="true" />{t("Voice input")}</h2>
            {tr.state === "idle" && voiceStatus ? (
              <span role="status"><span className="state-enter" key={voiceStatus[1]}><StateBadge tone={voiceStatus[0]}>{t(voiceStatus[1])}</StateBadge></span></span>
            ) : <TranslationStatus state={tr.state} compact />}
          </div>
          <div className="row-between text-sign-language">
            <span>{t("Spoken language")}</span>
            <LanguageSelector compact value={lang} label={t("Spoken language")} onChange={(v) => { tr.reset(); setLang(v); update({ outputLanguage: v }); }} />
          </div>
          {micPermission === "denied" && <Alert type="error" title={t("Microphone blocked")}>{t("Microphone access is blocked for this site. Allow it from the browser address bar, then try again.")}</Alert>}
          <VoiceControls supported={speech.supported} phase={speech.phase} soundActive={speech.soundActive} interim={speech.interim} error={speech.error}
            onStart={start} onStop={speech.stop} language={lang} consentDeclined={consent === false} />

          <div className="voice-transcript">
            <label className="label" htmlFor="vts-transcript">{t("Editable transcript")}</label>
            <textarea id="vts-transcript" className={`textarea${isUrdu(speech.transcript) ? " urdu" : ""}`} dir={speech.transcript ? "auto" : lang === "ur" ? "rtl" : "ltr"} rows={4} maxLength={MAX_INPUT}
              value={speech.transcript} onChange={(e) => {
                speech.setTranscript(e.target.value);
                if (tr.state !== "idle") tr.reset();
              }} placeholder={speech.supported ? t("Your words appear here. You can also type.") : t("Type your message here.")} />
          </div>
          {!captureActive && <TranslationExamples workspace language={lang} onSelect={value => { speech.setTranscript(value); tr.reset(); }} />}
          {tr.state === "notConnected" && <Alert type="warning" title={t("Translation service not connected")}>{tr.message}</Alert>}
          {tr.state === "error" && <Alert type="error">{tr.message}</Alert>}
          {tr.state === "done" && <SignSequence items={tr.items} />}
          <div className="row text-sign-submit">
            <button type="button" className="btn btn-secondary" onClick={clear} disabled={!speech.transcript && tr.state === "idle"}><Eraser size={18} aria-hidden="true" />{t("clear")}</button>
            <button type="button" className="btn btn-primary" onClick={translate} disabled={!speech.transcript.trim() || captureActive || tr.state === "loading"}>
              {tr.state === "loading" ? <Loader2 size={18} className="spin" aria-hidden="true" /> : <Languages size={18} aria-hidden="true" />}
              {t("Translate to PSL")}
            </button>
          </div>
        </div>

        <PslAvatarViewer workspace items={tr.items} connected={tr.state === "done"} loading={tr.state === "loading"} />
      </div>
    </div>
  );
}
