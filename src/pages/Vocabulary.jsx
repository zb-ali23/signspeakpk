import RecordCell from "../components/RecordCell.jsx";
// Supported vocabulary list (SRS FR 46). Shows exactly what the deployed release supports, nothing more.
import { useCallback, useEffect, useMemo, useState } from "react";
import { BookOpen, Search } from "lucide-react";
import { Alert, EmptyState, PageLoader } from "../components/Feedback.jsx";
import Modal from "../components/Modal.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { getVocabulary } from "../services/vocabularyService.js";

export default function Vocabulary() {
  const { settings, t } = useSettings();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [q, setQ] = useState("");
  const [type, setType] = useState("all");
  const [selected, setSelected] = useState(null);
  const formatCount = new Intl.NumberFormat(settings.uiLanguage);
  const typeLabel = (value) => t(value === "static" ? "Static" : value === "dynamic" ? "Dynamic" : value);
  const avatarLabel = (entry) => t(entry.hasAnimation ? "Available" : "No clip");

  const load = useCallback(() => {
    setError(null); setData(null);
    getVocabulary().then((d) => setData(d || { entries: [] })).catch(setError);
  }, []);
  useEffect(load, [load]);

  const entries = useMemo(() => {
    const list = data?.entries || [];
    const s = q.trim().toLowerCase();
    return list.filter((e) => (type === "all" || e.type === type) && (!s || [e.label, e.en, e.ur, e.category].some((v) => v && String(v).toLowerCase().includes(s))));
  }, [data, q, type]);

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="page-head">
        <div>
          <h1>{t("vocabulary")}</h1>
          <p>{t("The signs and phrases supported by the deployed release, with their Urdu and English text and avatar availability.")}</p>
        </div>
      </div>

      {error ? (
        <Alert type="warning" title={t("Vocabulary not available")} action={<button className="btn btn-secondary btn-sm" onClick={load}>{t("retry")}</button>}>
          {error.code === "not_configured" ? t("The backend address is not configured.") : t("The vocabulary service could not be reached.")}
        </Alert>
      ) : data === null ? <PageLoader records /> : (
        <div className="card catalogue-card">
          <div className="card-head">
            <div>
              <h2 className="row"><BookOpen size={20} aria-hidden="true" />{t("Reviewed signs")}</h2>
              <small className="muted catalogue-release">{t("Release")} <bdi>{data.release || t("Unknown")}</bdi></small>
            </div>
            <div className="catalogue-controls">
              <div className="input-group catalogue-search">
                <Search size={16} aria-hidden="true" />
                <input type="search" className="input" placeholder={t("Search")} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t("Search vocabulary")} />
              </div>
              <select className="select" value={type} onChange={(e) => setType(e.target.value)} aria-label={t("Sign type")}>
                <option value="all">{t("All types")}</option><option value="static">{t("Static")}</option><option value="dynamic">{t("Dynamic")}</option>
              </select>
            </div>
          </div>
          <p className="muted catalogue-count" role="status"><bdi>{formatCount.format(entries.length)} / {formatCount.format(data.entries?.length || 0)}</bdi> {t("entries")}</p>
          {!entries.length ? <EmptyState icon={BookOpen} title={t(data.entries?.length ? "No matching entries" : "No reviewed signs in this release")}
            action={(q || type !== "all") && <button className="btn btn-secondary" onClick={() => { setQ(""); setType("all"); }}>{t("Clear filters")}</button>} /> : (
            <div className="table-wrap record-wrap table-wrap-readable" tabIndex={0} role="region" aria-label={t("vocabulary")}>
              <table className="table record-table" role="table">
                <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">{t("Sign")}</th><th role="columnheader" scope="col">{t("Type")}</th><th role="columnheader" scope="col">{t("Category")}</th><th role="columnheader" scope="col">{t("English")}</th><th role="columnheader" scope="col">{t("Urdu")}</th><th role="columnheader" scope="col">{t("Avatar")}</th></tr></thead>
                <tbody role="rowgroup">
                  {entries.map((e) => (
                    <tr role="row" key={e.id || e.label}>
                      <RecordCell label={t("Sign")}><button className="catalogue-entry" onClick={() => setSelected(e)}><bdi>{e.label}</bdi></button></RecordCell>
                      <RecordCell label={t("Type")}>{typeLabel(e.type)}</RecordCell>
                      <RecordCell label={t("Category")}>{e.category || ""}</RecordCell>
                      <RecordCell label={t("English")}><bdi lang="en" dir="ltr">{e.en}</bdi></RecordCell>
                      <RecordCell label={t("Urdu")}><bdi lang="ur" dir="rtl">{e.ur}</bdi></RecordCell>
                      <RecordCell label={t("Avatar")}><span className={`badge badge-${e.hasAnimation ? "green" : "gray"}`}>{avatarLabel(e)}</span></RecordCell>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
      <Modal open={Boolean(selected)} title={selected && <bdi>{selected.label}</bdi>} onClose={() => setSelected(null)}
        actions={<button className="btn btn-secondary" onClick={() => setSelected(null)}>{t("closeRecord")}</button>}>
        {selected && <dl className="catalogue-details">
          <div><dt className="label">{t("English")}</dt><dd lang="en" dir="ltr">{selected.en || "–"}</dd></div>
          <div><dt className="label">{t("Urdu")}</dt><dd lang="ur" dir="rtl">{selected.ur || "–"}</dd></div>
          <div><dt className="label">{t("Type")}</dt><dd>{typeLabel(selected.type)}</dd></div>
          <div><dt className="label">{t("Avatar")}</dt><dd>{avatarLabel(selected)}</dd></div>
          {selected.category && <div><dt className="label">{t("Category")}</dt><dd dir="auto">{selected.category}</dd></div>}
        </dl>}
      </Modal>
    </div>
  );
}
