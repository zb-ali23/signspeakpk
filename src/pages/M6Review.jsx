import { useEffect, useMemo, useRef, useState } from "react";
import { FileUp, LockKeyhole, UserRound } from "lucide-react";
import LocalFilePicker from "../components/LocalFilePicker.jsx";
import { checkDraftFiles } from "../avatar/reviewFiles.js";
import LanguageSelector from "../components/LanguageSelector.jsx";
import PslAvatarViewer from "../components/PslAvatarViewer.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { request } from "../services/http.js";
import { MAX_INPUT, SignSequence } from "./TextToSign.jsx";

const CONVERSATION = "Hello. How are you? I am fine, thank you. I am a student. I am learning sign language. Nice to meet you. Goodbye.";

export default function M6Review() {
  const { t } = useSettings();
  const [text, setText] = useState(CONVERSATION);
  const [language, setLanguage] = useState("en");
  const [selection, setSelection] = useState([]);
  const [clipUrls, setClipUrls] = useState({});
  const [matches, setMatches] = useState([]);
  const [status, setStatus] = useState("");
  const generation = useRef(0);
  const fileVersion = useRef(0);
  const [fileError, setFileError] = useState([]);
  const [filesBusy, setFilesBusy] = useState(false);

  async function selectClips(files) {
    const version = ++fileVersion.current;
    setFilesBusy(true);
    const { accepted, rejected } = await checkDraftFiles(files);
    if (version !== fileVersion.current) return;
    setSelection(accepted);
    setFileError(rejected);
    setFilesBusy(false);
  }


  useEffect(() => {
    const urls = Object.fromEntries(selection.map(file => [file.name, URL.createObjectURL(file)]));
    setClipUrls(urls);
    return () => Object.values(urls).forEach(url => URL.revokeObjectURL(url));
  }, [selection]);

  const items = useMemo(() => matches.map(item => item.kind === "sign" ? {
    ...item, clipUrl: clipUrls[item.signId + ".json"],
  } : item), [matches, clipUrls]);
  const localClips = useMemo(() => Object.values(clipUrls), [clipUrls]);

  const missing = [...new Set(items.filter(item => item.kind === "sign" && !item.clipUrl).map(item => item.text))];

  function edit(nextText, nextLanguage) {
    generation.current++;
    setText(nextText);
    setLanguage(nextLanguage);
    setMatches([]);
    setStatus("");
  }

  async function translate(event) {
    event.preventDefault();
    const current = ++generation.current;
    setStatus("Mapping prototype phrases.");
    setMatches([]);
    try {
      const result = await request("/avatar/m6-review/translate", {
        method: "POST", body: { text: text.trim(), language },
      });
      if (generation.current !== current) return;
      setMatches(result.items);
      setStatus("Prototype mapping ready.");
    } catch (error) {
      if (generation.current === current) setStatus(error.message);
    }
  }

  return <div className="stack" style={{ gap: 20 }}>
    <div className="page-head"><div>
      <h1>{t("Private M6 prototype")}</h1>
      <p>{t("All seven animations passed visual review. Fluent signer review and publication permission are pending.")}</p>
    </div><span className="badge badge-gray"><LockKeyhole size={14} aria-hidden="true" />{t("Private drafts")}</span></div>
    <div className="review-layout">
      <form className="card stack" onSubmit={translate}>
        <div className="card-head"><h2 className="row"><FileUp size={20} aria-hidden="true" />{t("Draft setup")}</h2></div>
        <LocalFilePicker id="m6-clips" label={t("Local draft clips")} accept=".json" count={selection.length}
          hint={t("Select the seven clip JSONs from avatar-authoring/drafts. The files stay on this device.")}
          onPick={selectClips} />
        {filesBusy && <p role="status">{t("Checking draft files")}</p>}
        {fileError.length > 0 && <p className="field-error" role="alert">{t("Invalid or unsupported draft files:")} <bdi>{fileError.join(", ")}</bdi></p>}
        <LanguageSelector value={language} label={t("Message language")} onChange={next => edit(text, next)} />
        <label className="label" htmlFor="m6-text">{t("Prototype text")}</label>
        <textarea id="m6-text" className="textarea" dir="auto" rows={5} maxLength={MAX_INPUT}
          value={text} onChange={event => edit(event.target.value, language)} />
        <div className="row">
          <button className="btn btn-primary" disabled={filesBusy || !text.trim() || status === "Mapping prototype phrases."}>{t("Map prototype text")}</button>
          <button type="button" className="btn btn-secondary" onClick={() => edit(CONVERSATION, "en")}>{t("Use demo conversation")}</button>
        </div>
        <p role="status">{status && t(status)}</p>
        <a href="/scripts/avatar-review.html">{t("Open synchronized reference review")}</a>
      </form>
      <section className="card stack">
        <div className="card-head"><h2 className="row"><UserRound size={20} aria-hidden="true" />{t("Prototype playback")}</h2></div>
        <SignSequence items={items} />
        {missing.length > 0 &&
          <p role="status" className="muted">{t("Missing local clips:")} <bdi>{missing.join(", ")}</bdi></p>}
        <PslAvatarViewer items={items} localClips={localClips} connected={items.length > 0} compact />
      </section>
    </div>
  </div>;
}
