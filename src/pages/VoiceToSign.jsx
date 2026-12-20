// Voice to PSL avatar (SRS FR 20 to FR 23, FR 47). One spoken utterance is transcribed, shown for
// review and editing, then sent through the same text to sign translation as typed input.
import { useEffect, useState } from "react";
import { Languages, Eraser, Loader2 } from "lucide-react";
import LanguageSelector from "../components/LanguageSelector.jsx";
import VoiceControls from "../components/VoiceControls.jsx";
import PslAvatarViewer from "../components/PslAvatarViewer.jsx";
import { Alert } from "../components/Feedback.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { useSpeechRecognition } from "../hooks/useSpeechRecognition.js";
import { useCloudConsent } from "../hooks/useCloudConsent.jsx";
import { isUrdu } from "../utils/text.js";
import { SignSequence, TranslationStatus, TranslationExamples, useTextTranslation, MAX_INPUT } from "./TextToSign.jsx";

export default function VoiceToSign() {
  const { settings, update, t } = useSettings();
  const [lang, setLang] = useState(settings.outputLanguage);
  const speech = useSpeechRecognition();
  const { requestConsent, consentDialog, consent } = useCloudConsent();
  const tr = useTextTranslation();
  const [micPermission, setMicPermission] = useState("unknown");

  useEffect(() => {
    navigator.permissions?.query({ name: "microphone" }).then((p) => {
      setMicPermission(p.state);
      p.onchange = () => setMicPermission(p.state);
    }).catch(() => {});
  }, []);

  const start = async () => {
    // Browser speech recognition may send audio to the browser vendor's online service, so ask first (FR 47).
    const ok = await requestConsent(t("browserSttNotice"));
    if (!ok) return;
    tr.reset();
    speech.start(lang);
  };

  const translate = async () => {
    const text = speech.transcript.trim();
    if (!text) return;
    await tr.run(text, lang, "voiceToSign");
  };

  const clear = () => { speech.setTranscript(""); tr.reset(); };

  return (
    <div className="stack" style={{ gap: 20 }}>
      {consentDialog}
      <div className="page-head">
        <div>
          <h1>{t("voiceToSign")}</h1>
          <p>{t("Speak one short sentence. Check or edit the transcript, then translate it for the avatar.")}</p>
        </div>
      </div>

      <div className="grid grid-main">
        <div className="card stack">
          <div className="card-head">
            <h2>{t("microphone")}</h2>
            <LanguageSelector value={lang} label={t("Message language")} onChange={(v) => { tr.reset(); setLang(v); update({ outputLanguage: v }); }} />
          </div>
          {micPermission === "denied" && <Alert type="error" title={t("Microphone blocked")}>{t("Microphone access is blocked for this site. Allow it from the browser address bar, then try again.")}</Alert>}
          <VoiceControls supported={speech.supported} listening={speech.listening} interim={speech.interim} error={speech.error}
            onStart={start} onStop={speech.stop} language={lang} consentDeclined={consent === false} />

          <div>
            <label className="output-label" htmlFor="vts-transcript">{t("Editable transcript")}</label>
            <textarea id="vts-transcript" className={`textarea${isUrdu(speech.transcript) ? " urdu" : ""}`} dir={speech.transcript ? "auto" : lang === "ur" ? "rtl" : "ltr"} rows={4} maxLength={MAX_INPUT}
              value={speech.transcript} onChange={(e) => {
                speech.setTranscript(e.target.value);
                if (tr.state !== "idle") tr.reset();
              }} placeholder={speech.supported ? t("Your words appear here. You can also type.") : t("Type your message here.")} />
          </div>
          {!speech.listening && <TranslationExamples language={lang} onSelect={value => { speech.setTranscript(value); tr.reset(); }} />}
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button className="btn btn-secondary" onClick={clear} disabled={!speech.transcript && tr.state === "idle"}><Eraser size={18} />{t("clear")}</button>
            <button className="btn btn-primary" onClick={translate} disabled={!speech.transcript.trim() || speech.listening || tr.state === "loading"}>{tr.state === "loading" ? <Loader2 size={18} className="spin" /> : <Languages size={18} />}{t("translate")}</button>
          </div>
          <TranslationStatus state={tr.state} />
          {tr.state === "notConnected" && <Alert type="warning" title={t("Translation service not connected")}>{tr.message}</Alert>}
          {tr.state === "error" && <Alert type="error">{tr.message}</Alert>}
          {tr.state === "done" && <SignSequence items={tr.items} />}
        </div>

        <div className="card">
          <div className="card-head"><h2>{t("avatar")}</h2></div>
          <PslAvatarViewer items={tr.items} connected={tr.state === "done"} loading={tr.state === "loading"} />
        </div>
      </div>
    </div>
  );
}
