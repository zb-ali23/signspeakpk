// Shows the recognized sign sequence and the generated sentence separately (SRS FR 15, FR 48, BR 06).
import { Copy, Volume2, Eraser, Undo2, ScanLine } from "lucide-react";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { isUrdu } from "../utils/text.js";

// Direction follows the actual script of the text, so English labels stay LTR inside Urdu output.
const cls = (text) => (isUrdu(text) ? "rtl urdu" : "ltr");

export function LatestSign({ latest, emptyText }) {
  const { settings, t } = useSettings();
  return (
      <div className="recognition-latest" role="status">
        <div className="recognition-latest-top">
          <span><ScanLine size={19} aria-hidden="true" />{t("detectedSign")}</span>
          {latest ? <bdi className="big-sign">{latest.label}</bdi> : emptyText || <span aria-hidden="true">–</span>}
        </div>
        {latest ? (
          <div className="row-between recognition-latest-details">
            <div className="row">
              <span lang="en" className="ltr">{latest.textEn}</span>
              <span lang="ur" className="urdu rtl">{latest.textUr}</span>
            </div>
            {typeof latest.confidence === "number" && (
              <div style={{ minWidth: 120 }}>
                <div className="output-label">{t("confidence")}</div>
                <div className="meter" aria-label={`${t("confidence")} ${Math.round(latest.confidence * 100)}%`}><span style={{ width: `${Math.round(latest.confidence * 100)}%` }} /></div>
                <small><bdi>{new Intl.NumberFormat(settings.uiLanguage, { style: "percent" }).format(latest.confidence)}</bdi> {t("Model estimate. Actual accuracy can vary.")}</small>
              </div>
            )}
          </div>
        ) : null}
      </div>
  );
}

export default function TranslationOutput({ sequence, sentence, outputLanguage, onSpeak, onCopy, onClear, onRemoveLast, busy, speechPending }) {
  const { settings, t } = useSettings();
  const count = new Intl.NumberFormat(settings.uiLanguage).format(sequence.length);
  return (
    <div className="recognition-output">
      <div>
        <h3 id="recognized-signs">{t("Recognized signs")} <span className="badge badge-gray"><bdi>{count}</bdi></span></h3>
        {sequence.length ? (
          <ol className="recognition-signs" aria-labelledby="recognized-signs" dir={outputLanguage === "ur" ? "rtl" : "ltr"}>
            {sequence.map((sign, index) => {
              const text = (outputLanguage === "ur" ? sign.textUr : sign.textEn) || sign.label;
              return <li key={index} className="chip chip-sign"><bdi lang={isUrdu(text) ? "ur" : "en"}>{text}</bdi></li>;
            })}
          </ol>
        ) : <div className="recognition-signs recognition-empty">{t("No signs recognized yet.")}</div>}
        <div className="recognition-output-actions recognition-edit-actions">
          <button className="btn btn-ghost" onClick={onRemoveLast} disabled={busy || !sequence.length}><Undo2 size={17} className="flip-rtl" aria-hidden="true" />{t("removeLast")}</button>
          <button className="btn btn-ghost" onClick={onClear} disabled={busy || (!sentence && !sequence.length)}><Eraser size={17} aria-hidden="true" />{t("clear")}</button>
        </div>
      </div>
      <div>
        <h3>{t("generatedSentence")}</h3>
        <div className="recognition-sentence" aria-live="polite">
          {sentence ? <div lang={isUrdu(sentence) ? "ur" : "en"} className={cls(sentence)}>{sentence}</div> : t("Finish a phrase to see your translation.")}
        </div>
      </div>
      <div className="recognition-output-actions">
        <button className="btn btn-secondary" onClick={onSpeak} aria-disabled={speechPending} disabled={!sentence && !sequence.length}><Volume2 size={17} aria-hidden="true" />{t("speak")}</button>
        <button className="btn btn-secondary" onClick={onCopy} disabled={!sentence && !sequence.length}><Copy size={17} aria-hidden="true" />{t("copy")}</button>
      </div>
    </div>
  );
}
