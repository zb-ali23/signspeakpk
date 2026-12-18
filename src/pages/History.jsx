// Translation history (SRS FR 17, FR 18, FR 42). Text records only; saving is off by default.
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { History as HistoryIcon, Trash2, Copy, Eye } from "lucide-react";
import Modal from "../components/Modal.jsx";
import { Alert, EmptyState, ErrorMessage, PageLoader } from "../components/Feedback.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { useAuth } from "../contexts/AuthContext.jsx";
import { useToast } from "../contexts/ToastContext.jsx";
import { historyService } from "../services/historyService.js";
import { formatDateTime } from "../utils/format.js";
import { isUrdu } from "../utils/text.js";
import { DEV_MOCKS } from "../config/api.js";

const TYPE_LABEL = { recognition: "Sign to text", textToSign: "Text to sign", voiceToSign: "Voice to sign" };

export default function History() {
  const { settings, t } = useSettings();
  const { user } = useAuth();
  const { notify } = useToast();
  const [items, setItems] = useState(null);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState("all");
  const [confirm, setConfirm] = useState(false);
  const [opened, setOpened] = useState(null);
  const [cursor, setCursor] = useState(null);
  const [moreBusy, setMoreBusy] = useState(false);
  const loadVersion = useRef(0);

  const load = useCallback(() => {
    setError(null);
    const version = ++loadVersion.current;
    setCursor(null);
    setItems(null);
    historyService.list(user.id, filter === "all" ? null : filter).then((page) => {
      if (version === loadVersion.current) {
        setItems(page.items);
        setCursor(page.cursor);
      }
    }).catch((err) => { if (version === loadVersion.current) setError(err); });
  }, [user.id, filter]);
  useEffect(load, [load]);

  const remove = async (id) => {
    try { await historyService.remove(user.id, id); setItems((l) => l.filter((i) => i.id !== id)); notify(t("Entry deleted."), "success", 2000); }
    catch { notify(t("Could not delete the entry."), "error"); }
  };
  const clearAll = async () => {
    setConfirm(false);
    try { await historyService.clear(user.id); loadVersion.current++; setItems([]); setCursor(null); notify(t("History deleted."), "success", 2000); }
    catch { notify(t("Could not delete history."), "error"); }
  };
  const copy = async (text) => { try { await navigator.clipboard.writeText(text); notify(t("copied"), "success", 1500); } catch { notify(t("Copy is not allowed."), "error"); } };

  const shown = items || [];
  async function loadMore() {
    const version = loadVersion.current;
    setMoreBusy(true);
    try {
      const page = await historyService.list(user.id, filter === "all" ? null : filter, cursor);
      if (version === loadVersion.current) {
        setItems((existing) => [...existing, ...page.items]);
        setCursor(page.cursor);
      }
    } catch (err) { notify(t(err.message), "error"); }
    finally { setMoreBusy(false); }
  }

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="page-head">
        <div>
          <h1>{t("history")}</h1>
          <p>{t("Saved translations contain text only. Camera frames, hand landmarks and audio are never stored.")}</p>
        </div>
        <button className="btn btn-danger" onClick={() => setConfirm(true)} disabled={!items?.length}><Trash2 size={18} />{t("deleteAll")}</button>
      </div>

      {!settings.saveHistory && <Alert type="info" title={t("History saving is off")} action={<Link className="btn btn-secondary btn-sm" to="/app/settings">{t("Open settings")}</Link>}>{t("New translations are not saved. Turn on history in Settings if you want to keep them.")}</Alert>}
      {DEV_MOCKS && <Alert type="warning" title="Development storage">In development mock mode, history is kept in this browser's local storage, not on a server.</Alert>}

      <div className="card">
        <div className="card-head">
          <h2>{t("Entries")}</h2>
          <select className="select" style={{ width: 180 }} value={filter} onChange={(e) => setFilter(e.target.value)} aria-label={t("Filter by type")}>
            <option value="all">{t("All types")}</option>
            {Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}
          </select>
        </div>
        {error ? <ErrorMessage error={error} onRetry={load} title={t("History could not be loaded")} />
          : items === null ? <PageLoader />
          : !shown.length ? <EmptyState icon={HistoryIcon} title={t("No saved translations")}>{t("Entries appear here after you finish a phrase or translate text with history turned on.")}</EmptyState>
          : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>{t("Date")}</th><th>{t("Type")}</th><th>{t("Language")}</th><th>{t("Content")}</th><th><span className="sr-only">{t("Actions")}</span></th></tr></thead>
                <tbody>
                  {shown.map((i) => {
                    const text = i.sentence || i.input || (i.sequence || []).join(" ");
                    return (
                      <tr key={i.id}>
                        <td style={{ whiteSpace: "nowrap" }}>{formatDateTime(i.createdAt, settings.uiLanguage)}</td>
                        <td><span className="badge badge-gray">{t(TYPE_LABEL[i.type] || i.type)}</span></td>
                        <td>{i.language === "ur" ? t("urdu") : t("english")}</td>
                        <td>
                          <div className={isUrdu(text) ? "urdu rtl" : ""}>{text}</div>
                          {i.source === "dev" && <span className="badge badge-amber">DEV</span>}
                          {i.sequence?.length > 0 && (i.sentence || i.input) && <small className="muted">Sequence: {i.sequence.join(" · ")}</small>}
                        </td>
                        <td style={{ whiteSpace: "nowrap" }}>
                          <button className="icon-btn" onClick={() => setOpened(i)} aria-label={t("openRecord")} title={t("openRecord")}><Eye size={16} /></button>
                          <button className="icon-btn" onClick={() => copy(text)} aria-label={t("copy")} title={t("copy")}><Copy size={16} /></button>
                          <button className="icon-btn" onClick={() => remove(i.id)} aria-label={t("delete")} title={t("delete")}><Trash2 size={16} /></button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        {cursor && <button className="btn btn-secondary" onClick={loadMore} disabled={moreBusy}>{t("loadMoreRecords")}</button>}
      </div>

      <Modal open={Boolean(opened)} title={t("savedTranslation")} onClose={() => setOpened(null)}
        actions={<button className="btn btn-secondary" onClick={() => setOpened(null)}>{t("closeRecord")}</button>}>
        {opened && <div className="stack">
          <small>{formatDateTime(opened.createdAt, settings.uiLanguage)}</small>
          {opened.source === "dev" && <span className="badge badge-amber">DEV</span>}
          {opened.input && <p dir="auto">{opened.input}</p>}
          {opened.sequence?.length > 0 && <div><strong>{t("signSequence")}</strong><p dir="auto">{opened.sequence.join(" ? ")}</p></div>}
          {opened.sentence && <div><strong>{t("generatedSentence")}</strong><p dir="auto">{opened.sentence}</p></div>}
        </div>}
      </Modal>

      <Modal open={confirm} title={t("Delete all history?")} onClose={() => setConfirm(false)}
        actions={<><button className="btn btn-secondary" onClick={() => setConfirm(false)}>{t("cancel")}</button><button className="btn btn-danger" onClick={clearAll}>{t("deleteAll")}</button></>}>
        <p style={{ margin: 0 }}>{t("This permanently removes all saved translations for your account.")}</p>
      </Modal>
    </div>
  );
}
