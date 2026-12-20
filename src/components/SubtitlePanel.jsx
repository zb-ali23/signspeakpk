// Captions linked to the participant who produced them (SRS FR 25, FR 50, CI 07).
import { Captions } from "lucide-react";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { participantName } from "../utils/format.js";
import { isUrdu } from "../utils/text.js";

export default function SubtitlePanel({ captions = [], connected, title }) {
  const { t } = useSettings();
  return (
    <div>
      <div className="output-label row" style={{ gap: 6 }}><Captions size={14} aria-hidden="true" />{title || t("subtitles")}</div>
      <div className="subtitle-panel" aria-live="polite">
        {!connected && <div className="muted" style={{ padding: "8px 0" }}>{t("Subtitles are unavailable until the recognition and speech services connect to the call.")}</div>}
        {connected && !captions.length && <div className="muted" style={{ padding: "8px 0" }}>{t("No captions yet.")}</div>}
        {captions.map((c) => (
          <div key={c.id} className="subtitle-line">
            <strong><bdi>{participantName(c.from) || t("A user")}</bdi></strong> <span className="badge badge-gray">{t(c.source === "speech" ? "Speech" : "Sign")}</span>{" "}
            <bdi lang={isUrdu(c.text) ? "ur" : undefined}>{c.text}</bdi>
          </div>
        ))}
      </div>
    </div>
  );
}
