// Microphone controls for one spoken utterance (SRS FR 20). Uses the browser Web Speech API where supported.
import { Mic, Square } from "lucide-react";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { Alert } from "./Feedback.jsx";
import { SPEECH_ERROR_TEXT } from "../hooks/useSpeechRecognition.js";

export default function VoiceControls({ supported, listening, interim, error, onStart, onStop, language, consentDeclined }) {
  const { t } = useSettings();
  return (
    <div className="stack">
      <div className="row">
        {!listening ? (
          <button className="btn btn-navy" onClick={onStart} disabled={!supported}><Mic size={18} />{t("startListening")}</button>
        ) : (
          <button className="btn btn-danger" onClick={onStop}><Square size={16} />{t("stopListening")}</button>
        )}
        {listening && <span className="badge badge-red"><span className="live-dot" />{t("Listening")} ({language === "ur" ? "اردو" : "English"})</span>}
        {interim && <span className="muted">{interim}</span>}
      </div>
      {!supported && <Alert type="warning" title={t("Voice input is not available in this browser")}>{t("Type your message here.")}</Alert>}
      {consentDeclined && <Alert type="info">{t("You declined external speech processing. Typing remains available. You can change this in Settings.")}</Alert>}
      {error && <Alert type="error">{t(SPEECH_ERROR_TEXT[error] || SPEECH_ERROR_TEXT.unknown)}</Alert>}
      {supported && language === "ur" && <small className="muted">{t("Urdu recognition depends on the browser. If it is not supported, an error is shown and you can type instead.")}</small>}
    </div>
  );
}
