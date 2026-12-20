// Shows the recognized sign sequence and the generated sentence separately (SRS FR 15, FR 48, BR 06).
import { Copy, Volume2, Eraser, Undo2 } from "lucide-react";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { isUrdu } from "../utils/text.js";

// Direction follows the actual script of the text, so English labels stay LTR inside Urdu output.
const cls = (text) => (isUrdu(text) ? "rtl urdu" : "ltr");

export function LatestSign({ latest, emptyText }) {
  const { settings, t } = useSettings();
  return (
      <div className="output-box latest-sign" role="status">
        <div className="output-label">{t("detectedSign")}</div>
        {latest ? (
          <div className="row-between">
            <div>
              <div className="big-sign">{latest.label}</div>
              <div className="row" style={{ gap: 16, marginTop: 4 }}>
                <span className="ltr">{latest.textEn}</span>
                <span className="urdu rtl">{latest.textUr}</span>
              </div>
            </div>
            {typeof latest.confidence === "number" && (
              <div style={{ minWidth: 120 }}>
                <div className="output-label">{t("confidence")}</div>
                <div className="meter" aria-label={`${t("confidence")} ${Math.round(latest.confidence * 100)}%`}><span style={{ width: `${Math.round(latest.confidence * 100)}%` }} /></div>
                <small><bdi>{new Intl.NumberFormat(settings.uiLanguage, { style: "percent" }).format(latest.confidence)}</bdi> {t("Model estimate. Actual accuracy can vary.")}</small>
              </div>
            )}
          </div>
        ) : <div className="muted">{emptyText}</div>}
      </div>
  );
}

export default function TranslationOutput({ sequence, sentence, outputLanguage, onSpeak, onCopy, onClear, onRemoveLast, busy, speechPending }) {
  const { t } = useSettings();
  const seqText = sequence.map((s) => (outputLanguage === "ur" ? s.textUr || s.label : s.textEn || s.label)).join(" ");
  return (
    <div className="stack">
      <div className="output-box">
        <div className="output-label">{t("signSequence")}</div>
        {sequence.length ? <div lang={isUrdu(seqText) ? "ur" : "en"} className={cls(seqText)} style={{ fontSize: "1.1rem" }}>{seqText}</div> : <div className="muted">{t("emptySequence")}</div>}
      </div>
      <div className="output-box" style={{ background: "#fff" }}>
        <div className="output-label">{t("generatedSentence")}</div>
        {sentence ? <div lang={isUrdu(sentence) ? "ur" : "en"} className={cls(sentence)} style={{ fontSize: "1.15rem", fontWeight: 600 }}>{sentence}</div> : <div className="muted">{t("emptySentence")}</div>}
      </div>
      <div className="row">
        <button className="btn btn-secondary btn-sm" onClick={onSpeak} aria-disabled={speechPending} disabled={!sentence && !sequence.length}><Volume2 size={16} aria-hidden="true" />{t("speak")}</button>
        <button className="btn btn-secondary btn-sm" onClick={onCopy} disabled={!sentence && !sequence.length}><Copy size={16} />{t("copy")}</button>
        <button className="btn btn-secondary btn-sm" onClick={onRemoveLast} disabled={busy || !sequence.length}><Undo2 size={16} />{t("removeLast")}</button>
        <button className="btn btn-ghost btn-sm" onClick={onClear} disabled={busy || (!sentence && !sequence.length)}><Eraser size={16} />{t("clear")}</button>
      </div>
    </div>
  );
}
