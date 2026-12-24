// Captions linked to the participant who produced them (SRS FR 25, FR 50, CI 07).
import { Captions } from "lucide-react";
import { useEffect, useRef } from "react";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { participantName } from "../utils/format.js";
import { isUrdu } from "../utils/text.js";

export default function SubtitlePanel({ captions = [], connected }) {
  const { t } = useSettings();
  const log = useRef(null);
  const following = useRef(true);
  const status = connected ? (captions.length ? "On" : "Waiting for captions") : "Off";

  useEffect(() => {
    if (following.current) log.current.scrollTop = log.current.scrollHeight;
  }, [captions]);

  return (
    <div>
      <div className="text-sign-card-head">
        <h2 id="call-captions"><Captions size={21} aria-hidden="true" />{t("Live captions")}</h2>
        <span className={`badge badge-${connected && captions.length ? "green" : "gray"}`} role="status">{t(status)}</span>
      </div>
      <div className="subtitle-panel" role="log" aria-labelledby="call-captions" tabIndex={0} ref={log}
        onScroll={event => {
          const node = event.currentTarget;
          following.current = node.scrollHeight - node.clientHeight - node.scrollTop <= 12;
        }}>
        {!connected && <div className="muted">{t("Captions will appear when the call and recognition services connect.")}</div>}
        {connected && !captions.length && <div className="muted">{t("No captions yet.")}</div>}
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
