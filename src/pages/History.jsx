import RecordCell from "../components/RecordCell.jsx";
// Translation history (SRS FR 17, FR 18, FR 42). Text records only; saving is off by default.
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Trash2, Copy, Eye, LockKeyhole, Settings, SlidersHorizontal } from "lucide-react";
import Modal from "../components/Modal.jsx";
import { Alert, EmptyState, ErrorMessage, PageLoader } from "../components/Feedback.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { useAuth } from "../contexts/AuthContext.jsx";
import { useToast } from "../contexts/ToastContext.jsx";
import { historyService } from "../services/historyService.js";
import { formatDateTime } from "../utils/format.js";
import { isUrdu } from "../utils/text.js";
import { DEV_MOCKS } from "../config/api.js";
import "../styles/history.css";

const TYPE_LABEL = { recognition: "Sign to text", textToSign: "Text to sign", voiceToSign: "Voice to sign" };

function HistoryIllustration() {
  return (
    <svg className="history-illustration" viewBox="0 0 160 160" fill="none" aria-hidden="true" strokeLinecap="round" strokeLinejoin="round">
      <path d="M39 36V23a13 13 0 0 1 13-13h49l27 27v72H39Z" fill="#d9f4eb" stroke="#3aa88f" strokeWidth="3" />
      <path d="M101 10v20a7 7 0 0 0 7 7h20" stroke="#3aa88f" strokeWidth="3" />
      <path d="M20 35h55a13 13 0 0 1 9 4l15 15a13 13 0 0 1 4 9v68a13 13 0 0 1-13 13H20a13 13 0 0 1-13-13V48a13 13 0 0 1 13-13Z" fill="var(--card)" stroke="#007765" strokeWidth="3" />
      <path d="M24 58h30M24 75h61M24 92h43M24 109h26" stroke="var(--dashboard-navy)" strokeWidth="4.5" />
      <circle cx="112" cy="117" r="37" fill="var(--card)" />
      <path d="M83 113a29 29 0 1 1 2 16M77 104l5 12 12-6" stroke="#007765" strokeWidth="7" />
      <path d="M111 101v16l9 7" stroke="var(--dashboard-navy)" strokeWidth="4.5" />
      <path d="M128 1v10M149 7l-10 10M155 29h-11" stroke="#84cfba" strokeWidth="3.5" />
    </svg>
  );
}

export default function History() {
  const { settings, t } = useSettings();
  const { user } = useAuth();
  const { notify } = useToast();
  const [items, setItems] = useState(null);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState("all");
  const [confirm, setConfirm] = useState(null);
  const [deleting, setDeleting] = useState(false);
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

  const deleteConfirmed = async () => {
    if (!confirm || deleting) return;
    setDeleting(true);
    try {
      if (confirm.all) {
        await historyService.clear(user.id);
        loadVersion.current++;
        setItems([]);
        setCursor(null);
      } else {
        await historyService.remove(user.id, confirm.id);
        setItems(current => current?.filter(item => item.id !== confirm.id) ?? null);
      }
      notify(t(confirm.all ? "History deleted." : "Entry deleted."), "success", 2000);
      setConfirm(null);
    } catch {
      notify(t(confirm.all ? "Could not delete history." : "Could not delete the entry."), "error");
    } finally { setDeleting(false); }
  };
  const copy = async (text) => { try { await navigator.clipboard.writeText(text); notify(t("copied"), "success", 1500); } catch { notify(t("Copy is not allowed."), "error"); } };

  const shown = items || [];
  const filtered = filter !== "all";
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
    <div className="history-page">
      <header className="history-heading">
        <h1>{t("Translation history")}</h1>
        <p>{t("Review and manage your saved translations.")}</p>
      </header>

      {!settings.saveHistory && (
        <section className="history-notification" aria-labelledby="history-saving-title">
          <span className="history-shield">
            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 2 4 5v6c0 5 3.5 9 8 11 4.5-2 8-6 8-11V5Z" />
              <rect x="9" y="10" width="6" height="6" rx="1" />
              <path d="M10 10V8a2 2 0 0 1 4 0v2m-2 3v1" />
            </svg>
          </span>
          <div>
            <h2 id="history-saving-title">{t("History saving is off")}</h2>
            <p>{t("New translations won’t be saved until you turn on history.")}</p>
          </div>
          <Link className="btn btn-primary" to="/app/settings"><Settings size={18} aria-hidden="true" />{t("Open settings")}</Link>
        </section>
      )}
      {DEV_MOCKS && <Alert type="warning" title={t("Development storage")}>{t("In development mock mode, history is kept in this browser's local storage, not on a server.")}</Alert>}

      <section className="card history-card" aria-labelledby="saved-translations-title">
        <div className="history-toolbar">
          <div className="history-section-title">
            <h2 id="saved-translations-title">{t("Saved translations")}</h2>
            {items !== null && (
              <span className="history-count" role="status">
                <span className="sr-only">{t("Loaded entries")}: </span>
                {new Intl.NumberFormat(settings.uiLanguage).format(shown.length)}{cursor && <span aria-hidden="true">+</span>}
              </span>
            )}
          </div>
          <div className="history-tools">
            <div className="history-filter">
              <SlidersHorizontal size={17} aria-hidden="true" />
              <select className="select" value={filter} onChange={(e) => setFilter(e.target.value)} aria-label={t("Filter by type")}>
                <option value="all">{t("All types")}</option>
                {Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}
              </select>
            </div>
            <div className="history-delete-control">
              <button className="btn btn-secondary history-delete-all" onClick={() => setConfirm({ all: true })} disabled={!items?.length || deleting}><Trash2 size={17} aria-hidden="true" />{t("deleteAll")}</button>
            </div>
          </div>
        </div>
        {error ? <ErrorMessage error={error} onRetry={load} title={t("History could not be loaded")} />
          : items === null ? <PageLoader records />
          : !shown.length ? (
            <EmptyState icon={HistoryIllustration} title={t(filtered ? "No translations match this filter" : "No saved translations yet")}
              action={!filtered && settings.saveHistory && <Link className="btn btn-secondary" to="/app/text-to-sign">{t("textToSign")}</Link>}>
              {t(filtered ? "Choose another type to see other saved translations." : "When history is on, your translations will appear here.")}
            </EmptyState>
          )
          : (
            <div className="table-wrap record-wrap table-wrap-readable" tabIndex={0} role="region" aria-label={t("Entries")}>
              <table className="table record-table" role="table">
                <thead role="rowgroup"><tr role="row"><th role="columnheader">{t("Date")}</th><th role="columnheader">{t("Type")}</th><th role="columnheader">{t("Language")}</th><th role="columnheader">{t("Content")}</th><th role="columnheader"><span className="sr-only">{t("Actions")}</span></th></tr></thead>
                <tbody role="rowgroup">
                  {shown.map((i) => {
                    const text = i.sentence || i.input || (i.sequence || []).join(" ");
                    return (
                      <tr role="row" key={i.id}>
                        <RecordCell label={t("Date")} style={{ whiteSpace: "nowrap" }}>{formatDateTime(i.createdAt, settings.uiLanguage)}</RecordCell>
                        <RecordCell label={t("Type")}><span className="badge badge-gray history-type">{t(TYPE_LABEL[i.type] || i.type)}</span></RecordCell>
                        <RecordCell label={t("Language")}>{i.language === "ur" ? t("urdu") : t("english")}</RecordCell>
                        <RecordCell label={t("Content")} className="history-record-content record-wide">
                          <div dir="auto" className={isUrdu(text) ? "urdu" : ""}>{text}</div>
                          {i.source === "dev" && <span className="badge badge-amber">DEV</span>}
                          {i.sequence?.length > 0 && (i.sentence || i.input) && <small className="muted">Sequence: {i.sequence.join(" · ")}</small>}
                        </RecordCell>
                        <RecordCell label={t("Actions")} style={{ whiteSpace: "nowrap" }}>
                          <button className="icon-btn" onClick={() => setOpened(i)} aria-label={t("openRecord")} title={t("openRecord")}><Eye size={16} /></button>
                          <button className="icon-btn" onClick={() => copy(text)} aria-label={t("copy")} title={t("copy")}><Copy size={16} /></button>
                          <button className="icon-btn" onClick={() => setConfirm({ id: i.id })} aria-label={t("delete")} title={t("delete")}><Trash2 size={16} /></button>
                        </RecordCell>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        {cursor && <button className="btn btn-secondary" onClick={loadMore} disabled={moreBusy}>{t("loadMoreRecords")}</button>}
        <footer className="history-privacy">
          <LockKeyhole size={20} aria-hidden="true" />
          <p>{t("Only text is saved. Camera frames, hand landmarks and audio are never stored.")}</p>
        </footer>
      </section>

      <Modal open={Boolean(opened)} title={t("savedTranslation")} onClose={() => setOpened(null)}
        actions={<button className="btn btn-secondary" onClick={() => setOpened(null)}>{t("closeRecord")}</button>}>
        {opened && <div className="stack history-record-details">
          <small>{formatDateTime(opened.createdAt, settings.uiLanguage)}</small>
          {opened.source === "dev" && <span className="badge badge-amber">DEV</span>}
          {opened.input && <p dir="auto">{opened.input}</p>}
          {opened.sequence?.length > 0 && <div><strong>{t("signSequence")}</strong><p dir="auto">{opened.sequence.join(" · ")}</p></div>}
          {opened.sentence && <div><strong>{t("generatedSentence")}</strong><p dir="auto">{opened.sentence}</p></div>}
        </div>}
      </Modal>

      <Modal open={Boolean(confirm)} title={t(confirm?.all ? "Delete all history?" : "Delete this translation?")} onClose={() => { if (!deleting) setConfirm(null); }}
        actions={<><button className="btn btn-secondary" disabled={deleting} onClick={() => setConfirm(null)}>{t("cancel")}</button><button className="btn btn-danger" disabled={deleting} onClick={deleteConfirmed}>{t(deleting ? "Deleting" : confirm?.all ? "deleteAll" : "delete")}</button></>}>
        <p>{t(confirm?.all ? "This permanently removes all saved translations for your account." : "This permanently removes this saved translation.")}</p>
      </Modal>
    </div>
  );
}
