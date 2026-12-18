// Supported vocabulary list (SRS FR 46). Shows exactly what the deployed release supports, nothing more.
import { useCallback, useEffect, useMemo, useState } from "react";
import { BookOpen, Search } from "lucide-react";
import { Alert, EmptyState, PageLoader } from "../components/Feedback.jsx";
import { AvailabilityBadge } from "../components/StatusBadge.jsx";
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
        <AvailabilityBadge kind="backend" />
      </div>

      {error ? (
        <Alert type="warning" title={t("Vocabulary not available")} action={<button className="btn btn-secondary btn-sm" onClick={load}>{t("retry")}</button>}>
          {error.code === "not_configured" ? t("The backend address is not configured.") : t("The vocabulary service could not be reached.")} The supported list is published by the backend with each tested model release, so it is not shown until the backend is connected.
        </Alert>
      ) : data === null ? <PageLoader /> : (
        <div className="card">
          <div className="card-head">
            <h2>Release {data.release || "unknown"} <small className="muted">({data.entries?.length || 0} entries)</small></h2>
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
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th>{t("Sign")}</th><th>{t("Type")}</th><th>{t("Category")}</th><th>{t("English")}</th><th>{t("Urdu")}</th><th>{t("Avatar")}</th></tr></thead>
                <tbody>
                  {entries.map((e) => (
                    <tr key={e.id || e.label}>
                      <td><strong>{e.label}</strong></td>
                      <td>{e.type}</td>
                      <td>{e.category || ""}</td>
                      <td>{e.en}</td>
                      <td className="urdu rtl">{e.ur}</td>
                      <td>{e.hasAnimation ? <span className="badge badge-green">{t("Available")}</span> : <span className="badge badge-gray">{t("Not yet")}</span>}</td>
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
