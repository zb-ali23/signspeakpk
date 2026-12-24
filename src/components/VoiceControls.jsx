// Microphone controls for one spoken utterance (SRS FR 20). Uses the browser Web Speech API where supported.
import { Loader2, Mic, Square } from "lucide-react";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { Alert } from "./Feedback.jsx";
import { SPEECH_ERROR_TEXT } from "../hooks/useSpeechRecognition.js";

const BAR_HEIGHTS = [3, 5, 8, 14, 21, 28, 21, 14, 8, 5, 3];

function Waveform() {
  return (
    <span className="voice-waveform" aria-hidden="true">
      {BAR_HEIGHTS.map((height, index) => (
        <span key={index} style={{ "--bar-height": `${height}px`, "--bar-delay": `${index * -85}ms` }} />
      ))}
    </span>
  );
}

export default function VoiceControls({ supported, phase, soundActive, interim, error, onStart, onStop, language, consentDeclined }) {
  const { t } = useSettings();
  const listening = phase === "listening";
  const processing = phase === "processing";
  return (
    <div className="voice-capture">
      <div className={`voice-recording${listening && soundActive ? " voice-sound-active" : ""}`}>
        <Waveform />
        {listening ? (
          <button type="button" className="btn btn-danger" onClick={onStop}><Square size={16} aria-hidden="true" />{t("stopListening")}</button>
        ) : processing ? (
          <button type="button" className="btn btn-primary" disabled><Loader2 size={18} aria-hidden="true" className="spin" />{t("Processing speech")}</button>
        ) : (
          <button type="button" className="btn btn-primary" onClick={onStart} disabled={!supported}><Mic size={18} aria-hidden="true" />{t("startListening")}</button>
        )}
        <Waveform />
      </div>
      {supported && <p className="muted">{t("You can also type if speech recognition is unavailable.")}</p>}
      {interim && <p className="muted voice-interim" dir="auto">{interim}</p>}
      {!supported && <Alert type="warning" title={t("Voice input is not available in this browser")}>{t("Type your message here.")}</Alert>}
      {consentDeclined && <Alert type="info">{t("You declined external speech processing. Typing remains available. You can change this in Settings.")}</Alert>}
      {error && <Alert type="error">{t(SPEECH_ERROR_TEXT[error] || SPEECH_ERROR_TEXT.unknown)}</Alert>}
      {supported && language === "ur" && <small className="muted">{t("Urdu recognition depends on the browser. If it is not supported, an error is shown and you can type instead.")}</small>}
    </div>
  );
}
