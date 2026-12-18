// Captions linked to the participant who produced them (SRS FR 25, FR 50, CI 07).
import { Captions } from "lucide-react";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { isUrdu } from "../utils/text.js";

export default function SubtitlePanel({ captions = [], connected, title }) {
  const { t } = useSettings();
  return (
    <div>
      <div className="output-label row" style={{ gap: 6 }}><Captions size={14} aria-hidden="true" />{title || t("subtitles")}</div>
      <div className="subtitle-panel" aria-live="polite">
        {!connected && <div className="muted" style={{ padding: "8px 0" }}>Subtitles are not available yet. They need the recognition and speech services to be connected to the call.</div>}
        {connected && !captions.length && <div className="muted" style={{ padding: "8px 0" }}>No captions yet.</div>}
        {captions.map((c) => (
          <div key={c.id} className="subtitle-line">
            <strong>{c.from}</strong> <span className="badge badge-gray">{c.source === "speech" ? "speech" : "sign"}</span>{" "}
            <span className={isUrdu(c.text) ? "urdu rtl" : ""}>{c.text}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
