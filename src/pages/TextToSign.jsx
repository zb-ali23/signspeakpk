// Text to PSL avatar translation (SRS FR 19, FR 21 to FR 23, UI 06).
// The backend matches phrases against reviewed PSL assets (longest phrase first) and returns animation
// files. Without it the screen shows the typed words only and says that translation is not connected.
import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Languages, Eraser, Loader2, Info } from "lucide-react";
import LanguageSelector from "../components/LanguageSelector.jsx";
import PslAvatarViewer from "../components/PslAvatarViewer.jsx";
import { Alert } from "../components/Feedback.jsx";
import { AvailabilityBadge, StateBadge } from "../components/StatusBadge.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { translateTextToSign } from "../services/translationService.js";
import { tokenize, coverageSummary, isUrdu } from "../utils/text.js";

export const MAX_INPUT = 500;

export function SignSequence({ items }) {
  const { t } = useSettings();
  if (!items.length) return null;
  const sum = coverageSummary(items);
  const unsupported = items.filter((i) => i.kind === "unsupported");
  return (
    <div className="stack">
      <div className="output-label">{t("coverage")}</div>
      <div className="row">
        <span className="badge badge-green">{t("matched")}: {sum.sign}</span>
        <span className="badge badge-blue">{t("fingerspelled")}: {sum.fingerspell}</span>
        <span className="badge badge-red">{t("unsupported")}: {sum.unsupported}</span>
      </div>
      <div className="chips" aria-label={t("Sign sequence")}>
        {items.map((i, idx) => (
          <span key={idx} className={`chip chip-${i.kind === "sign" ? "sign" : i.kind === "fingerspell" ? "spell" : "unsupported"}${isUrdu(i.text) ? " urdu" : ""}`}>{i.text}</span>
        ))}
      </div>
      {unsupported.length > 0 && (
        <Alert type="warning" title={t("Some words have no reviewed sign")}>
          <span dir="auto">{unsupported.map((u) => u.text).join(", ")}</span>
        </Alert>
      )}
    </div>
  );
}

export function useTextTranslation() {
  const { t } = useSettings();
  const [items, setItems] = useState([]);
  const [state, setState] = useState("idle"); // idle | loading | done | notConnected | error
  const [message, setMessage] = useState("");
  const generation = useRef(0);
  const submission = useRef(null);
  const run = async (text, language, source) => {
    const current = ++generation.current;
    const key = JSON.stringify([text.trim(), language, source]);
    if (submission.current?.key !== key) submission.current = { key, id: crypto.randomUUID() };
    const { id } = submission.current;
    setState("loading");
    setMessage("");
    try {
      const res = await translateTextToSign(text.trim(), language, source, id);
      if (current !== generation.current) return null;
      setItems(res?.items || []);
      submission.current = null;
      setState("done");
      return res?.items || [];
    } catch (e) {
      if (current !== generation.current) return null;
      setItems([]);
      if (e.code === "not_configured" || e.code === "network" || e.code === "timeout") {
        setState("notConnected");
        setMessage(e.code === "not_configured" ? t("The backend address is not configured.") : t("The translation server could not be reached."));
      } else {
        setState("error");
        setMessage(t(e.message || "Translation failed."));
      }
      return null;
    }
  };
  const reset = () => { generation.current++; setItems([]); setState("idle"); setMessage(""); };
  return { items, state, message, run, reset };
}

export default function TextToSign() {
  const { settings, update, t } = useSettings();
  const [text, setText] = useState("");
  const [lang, setLang] = useState(settings.outputLanguage);
  const tr = useTextTranslation();
  const words = tokenize(text, lang);

  const submit = async (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    await tr.run(text, lang);
  };

  const clear = () => { setText(""); tr.reset(); };
  const changeLang = (v) => { tr.reset(); setLang(v); update({ outputLanguage: v }); };

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="page-head">
        <div>
          <h1>{t("textToSign")}</h1>
          {import.meta.env.DEV && <Link to="/app/m6-review">Private M6 prototype</Link>}
          <p>{t("Type a short message in Urdu or English. Supported phrases are shown by the avatar in order; missing words are fingerspelled when letter animations exist, or listed as unsupported.")}</p>
        </div>
        <div className="row"><AvailabilityBadge kind="backend" /></div>
      </div>

      <div className="grid grid-main">
        <form className="card stack" onSubmit={submit}>
          <div className="card-head">
            <h2>{t("Message")}</h2>
            <LanguageSelector compact value={lang} onChange={changeLang} />
          </div>
          <label className="sr-only" htmlFor="tts-input">{t("enterText")}</label>
          <textarea id="tts-input" className={`textarea${isUrdu(text) ? " urdu" : ""}`} dir={text ? "auto" : lang === "ur" ? "rtl" : "ltr"} rows={6} maxLength={MAX_INPUT}
            placeholder={t("enterText")} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="row-between">
            <small className="muted">{text.length} / {MAX_INPUT} characters, {words.length} words</small>
            <div className="row">
              <button type="button" className="btn btn-secondary" onClick={clear} disabled={!text && tr.state === "idle"}><Eraser size={18} />{t("clear")}</button>
              <button className="btn btn-primary" disabled={!text.trim() || tr.state === "loading"}>{tr.state === "loading" ? <Loader2 size={18} className="spin" /> : <Languages size={18} />}{t("translate")}</button>
            </div>
          </div>

          <div className="row-between">
            <span className="label">{t("status")}</span>
            {tr.state === "idle" && <StateBadge tone="gray">{t("Ready")}</StateBadge>}
            {tr.state === "loading" && <StateBadge tone="blue">{t("Translating")}</StateBadge>}
            {tr.state === "done" && <StateBadge tone="green">{t("Translated")}</StateBadge>}
            {tr.state === "notConnected" && <StateBadge tone="amber">{t("Translation service not connected")}</StateBadge>}
            {tr.state === "error" && <StateBadge tone="red">{t("Error")}</StateBadge>}
          </div>

          {tr.state === "notConnected" && (
            <Alert type="warning" title={t("Translation service not connected")}>
              {tr.message}
            </Alert>
          )}
          {tr.state === "error" && <Alert type="error">{tr.message}</Alert>}

          {tr.state === "done" ? <SignSequence items={tr.items} /> : words.length > 0 && (
            <div>
              <div className="output-label row" style={{ gap: 6 }}><Info size={14} />{t("Input words (not translated yet)")}</div>
              <div className="chips">{words.map((w, i) => <span key={i} className={`chip${isUrdu(w) ? " urdu" : ""}`}>{w}</span>)}</div>
            </div>
          )}
        </form>

        <div className="card">
          <div className="card-head"><h2>{t("avatar")}</h2>{tr.state === "done" && <small className="muted">{tr.items.length} items</small>}</div>
          <PslAvatarViewer items={tr.items} connected={tr.state === "done"} />
        </div>
      </div>
    </div>
  );
}
