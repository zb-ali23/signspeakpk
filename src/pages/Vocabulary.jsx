import RecordCell from "../components/RecordCell.jsx";
// Supported vocabulary list (SRS FR 46). Shows exactly what the deployed release supports, nothing more.
import { useCallback, useEffect, useMemo, useState } from "react";
import { BookOpen, Search } from "lucide-react";
import { Alert, EmptyState, PageLoader } from "../components/Feedback.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { getVocabulary } from "../services/vocabularyService.js";

export default function Vocabulary() {
  const { t } = useSettings();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [q, setQ] = useState("");
  const [type, setType] = useState("all");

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
      ) : data === null ? <PageLoader /> : (
        <div className="card">
          <div className="card-head">
            <h2>{t("Release")} <bdi>{data.release || t("Unknown")}</bdi> <small className="muted">({data.entries?.length || 0} {t("entries")})</small></h2>
            <div className="row">
              <div className="input-group" style={{ position: "relative" }}>
                <Search size={16} style={{ position: "absolute", insetInlineStart: 10, top: 12, color: "var(--muted)" }} aria-hidden="true" />
                <input className="input" style={{ paddingInlineStart: 34, width: 220 }} placeholder={t("Search")} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t("Search vocabulary")} />
              </div>
              <select className="select" style={{ width: 150 }} value={type} onChange={(e) => setType(e.target.value)} aria-label={t("Sign type")}>
                <option value="all">{t("All types")}</option><option value="static">{t("Static")}</option><option value="dynamic">{t("Dynamic")}</option>
              </select>
            </div>
          </div>
          {!entries.length ? <EmptyState icon={BookOpen} title={t("No matching entries")} /> : (
            <div className="table-wrap record-wrap table-wrap-readable" tabIndex={0} role="region" aria-label={t("vocabulary")}>
              <table className="table record-table" role="table">
                <thead role="rowgroup"><tr role="row"><th role="columnheader" scope="col">{t("Sign")}</th><th role="columnheader" scope="col">{t("Type")}</th><th role="columnheader" scope="col">{t("Category")}</th><th role="columnheader" scope="col">{t("English")}</th><th role="columnheader" scope="col">{t("Urdu")}</th><th role="columnheader" scope="col">{t("Avatar")}</th></tr></thead>
                <tbody role="rowgroup">
                  {entries.map((e) => (
                    <tr role="row" key={e.id || e.label}>
                      <RecordCell label={t("Sign")}><strong>{e.label}</strong></RecordCell>
                      <RecordCell label={t("Type")}>{t(e.type === "static" ? "Static" : e.type === "dynamic" ? "Dynamic" : e.type)}</RecordCell>
                      <RecordCell label={t("Category")}>{e.category || ""}</RecordCell>
                      <RecordCell label={t("English")} lang="en" dir="ltr">{e.en}</RecordCell>
                      <RecordCell label={t("Urdu")} lang="ur" dir="rtl">{e.ur}</RecordCell>
                      <RecordCell label={t("Avatar")}>{e.hasAnimation ? <span className="badge badge-green">{t("Available")}</span> : <span className="badge badge-gray">{t("No clip")}</span>}</RecordCell>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
