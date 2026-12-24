// Text to PSL avatar translation (SRS FR 19, FR 21 to FR 23, UI 06).
// The backend matches phrases against reviewed PSL assets (longest phrase first) and returns animation
// files. Without it the screen shows the typed words only and says that translation is not connected.
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ArrowUpRight, BookOpen, Languages, Eraser, Loader2, LockKeyhole, SquarePen } from "lucide-react";
import LanguageSelector from "../components/LanguageSelector.jsx";
import PslAvatarViewer from "../components/PslAvatarViewer.jsx";
import { Alert } from "../components/Feedback.jsx";
import { StateBadge } from "../components/StatusBadge.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { getVocabulary } from "../services/vocabularyService.js";
import { translateTextToSign } from "../services/translationService.js";
import { coverageSummary, isUrdu } from "../utils/text.js";
import "../styles/text-to-sign.css";

export const MAX_INPUT = 500;

const TRANSLATION_STATUS = {
  idle: ["gray", "Ready"],
  loading: ["blue", "Translating"],
  done: ["green", "Translated"],
  notConnected: ["amber", "Translation service not connected"],
  error: ["red", "Error"],
};

export function TranslationStatus({ state, compact = false }) {
  const { t } = useSettings();
  const [tone, label] = TRANSLATION_STATUS[state];
  return (
    <div className="row-between" role="status">
      {!compact && <span className="label">{t("status")}</span>}
      <StateBadge tone={compact && state === "idle" ? "green" : tone}>{t(label)}</StateBadge>
    </div>
  );
}

export function TranslationExamples({ language, onSelect, workspace = false }) {
  const { t } = useSettings();
  const [entries, setEntries] = useState([]);
  useEffect(() => {
    let active = true;
    getVocabulary().then(data => { if (active) setEntries(data.entries ?? []); }).catch(() => {});
    return () => { active = false; };
  }, []);

  const examples = [...new Set(entries.filter(entry => entry.hasAnimation)
    .map(entry => entry[language]?.split(" / ")[0]).filter(example => example && example.length <= MAX_INPUT))].slice(0, 3);

  return (
    <div className="row translation-examples">
      {examples.length > 0 && <span className="label">{t("Try a reviewed phrase")}</span>}
      {examples.map(example => (
        <button type="button" className="btn btn-secondary btn-sm" key={example} onClick={() => onSelect(example)}>
          <bdi lang={language}>{example}</bdi>
        </button>
      ))}
      <Link className={workspace ? "text-sign-vocabulary" : undefined} to="/app/vocabulary">
        {workspace && <BookOpen size={18} aria-hidden="true" />}
        {t("Browse reviewed signs")}
        {workspace && <ArrowRight size={16} className="flip-rtl" aria-hidden="true" />}
      </Link>
    </div>
  );
}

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
          <span key={idx} dir="auto" className={`chip chip-${i.kind === "sign" ? "sign" : i.kind === "fingerspell" ? "spell" : "unsupported"}${isUrdu(i.text) ? " urdu" : ""}`}>{i.text}</span>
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
        setMessage(e.code === "not_configured" ? t("Translation is unavailable on this installation.") : t("The translation server could not be reached."));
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

  const submit = async (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    await tr.run(text, lang);
  };

  const clear = () => { setText(""); tr.reset(); };
  const changeLang = (v) => { tr.reset(); setLang(v); update({ outputLanguage: v }); };

  return (
    <div className="text-sign-page">
      <header className="text-sign-heading">
        <div>
          <h1>{t("Translate text into signs")}</h1>
          <p>{t("Type in English or Urdu to see supported signs performed by the avatar.")}</p>
        </div>
        {import.meta.env.DEV && (
          <Link className="text-sign-private" to="/app/m6-review">
            <LockKeyhole size={17} aria-hidden="true" />{t("Private M6 prototype")}<ArrowUpRight size={16} className="flip-rtl" aria-hidden="true" />
          </Link>
        )}
      </header>

      <div className="text-sign-panels">
        <form className="card text-sign-message" onSubmit={submit}>
          <div className="text-sign-card-head">
            <h2><SquarePen size={22} aria-hidden="true" />{t("Message")}</h2>
            <TranslationStatus state={tr.state} compact />
          </div>
          <div className="row-between text-sign-language">
            <span>{t("Message language")}</span>
            <LanguageSelector compact value={lang} onChange={changeLang} label={t("Message language")} />
          </div>
          <label className="sr-only" htmlFor="tts-input">{t("enterText")}</label>
          <div className="text-sign-input">
            <textarea id="tts-input" className={`textarea${isUrdu(text) ? " urdu" : ""}`} dir={text ? "auto" : lang === "ur" ? "rtl" : "ltr"} rows={4} maxLength={MAX_INPUT}
              aria-describedby="tts-count" value={text} onChange={(e) => {
                setText(e.target.value);
                if (tr.state !== "idle") tr.reset();
              }} />
            <small className="muted" id="tts-count"><bdi>{text.length} / {MAX_INPUT}</bdi> <span className="sr-only">{t("characters")}</span></small>
          </div>
          <TranslationExamples workspace language={lang} onSelect={value => { setText(value); tr.reset(); }} />
          {tr.state === "notConnected" && (
            <Alert type="warning" title={t("Translation service not connected")}>
              {tr.message}
            </Alert>
          )}
          {tr.state === "error" && <Alert type="error">{tr.message}</Alert>}

          {tr.state === "done" && <SignSequence items={tr.items} />}
          <div className="row text-sign-submit">
            <button type="button" className="btn btn-secondary" onClick={clear} disabled={!text && tr.state === "idle"}><Eraser size={18} aria-hidden="true" />{t("clear")}</button>
            <button className="btn btn-primary" disabled={!text.trim() || tr.state === "loading"}>
              {tr.state === "loading" ? <Loader2 size={18} className="spin" aria-hidden="true" /> : <Languages size={18} aria-hidden="true" />}
              {t("Translate to PSL")}
            </button>
          </div>
        </form>

        <PslAvatarViewer workspace items={tr.items} connected={tr.state === "done"} loading={tr.state === "loading"} />
      </div>
    </div>
  );
}
