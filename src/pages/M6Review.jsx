import { useEffect, useMemo, useRef, useState } from "react";
import LanguageSelector from "../components/LanguageSelector.jsx";
import PslAvatarViewer from "../components/PslAvatarViewer.jsx";
import { request } from "../services/http.js";
import { MAX_INPUT, SignSequence } from "./TextToSign.jsx";

const CONVERSATION = "Hello. How are you? I am fine, thank you. I am a student. I am learning sign language. Nice to meet you. Goodbye.";

export default function M6Review() {
  const [text, setText] = useState(CONVERSATION);
  const [language, setLanguage] = useState("en");
  const [selection, setSelection] = useState([]);
  const [clipUrls, setClipUrls] = useState({});
  const [matches, setMatches] = useState([]);
  const [status, setStatus] = useState("");
  const generation = useRef(0);

  useEffect(() => {
    const urls = Object.fromEntries(selection.map(file => [file.name, URL.createObjectURL(file)]));
    setClipUrls(urls);
    return () => Object.values(urls).forEach(url => URL.revokeObjectURL(url));
  }, [selection]);

  const items = useMemo(() => matches.map(item => item.kind === "sign" ? {
    ...item, clipUrl: clipUrls[item.signId + ".json"],
  } : item), [matches, clipUrls]);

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
      <h1>Private M6 prototype</h1>
      <p>All seven animations passed visual review. Fluent signer review and publication permission are pending.</p>
    </div></div>
    <div className="grid grid-main">
      <form className="card stack" onSubmit={translate}>
        <label htmlFor="m6-clips">Local draft clips</label>
        <input id="m6-clips" type="file" accept=".json" multiple style={{ maxWidth: "100%" }}
          onChange={event => setSelection([...new Map([...event.target.files]
            .filter(file => /^[a-z0-9-]+\.json$/.test(file.name))
            .map(file => [file.name, file])).values()])} />
        <small>Select the seven clip JSONs from avatar-authoring/drafts. The files stay on this device.</small>
        <LanguageSelector compact value={language} onChange={next => edit(text, next)} />
        <label htmlFor="m6-text">Prototype text</label>
        <textarea id="m6-text" className="textarea" dir="auto" rows={5} maxLength={MAX_INPUT}
          value={text} onChange={event => edit(event.target.value, language)} />
        <div className="row">
          <button className="btn btn-primary" disabled={!text.trim()}>Map prototype text</button>
          <button type="button" className="btn btn-secondary" onClick={() => edit(CONVERSATION, "en")}>Use demo conversation</button>
        </div>
        <p role="status">{status}</p>
        <a href="/scripts/avatar-review.html">Open synchronized reference review</a>
      </form>
      <section className="card stack">
        <h2>Prototype playback</h2>
        <SignSequence items={items} />
        {items.some(item => item.kind === "sign" && !item.clipUrl) &&
          <p role="status">Select the local clip files for matched phrases to play them.</p>}
        <PslAvatarViewer items={items} connected={items.length > 0} compact />
      </section>
    </div>
  </div>;
}
