// User feedback (SRS FR 38).
import { useState } from "react";
import { Send, Loader2, MessageSquare } from "lucide-react";
import { FormField } from "../components/FormControls.jsx";
import { Alert } from "../components/Feedback.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { useAuth } from "../contexts/AuthContext.jsx";
import { useToast } from "../contexts/ToastContext.jsx";
import { feedbackService } from "../services/feedbackService.js";
import { DEV_MOCKS } from "../config/api.js";

const CATEGORIES = [
  ["recognition", "Wrong or missed sign recognition"],
  ["translation", "Text or voice translation"],
  ["avatar", "Avatar animation"],
  ["call", "Video call or subtitles"],
  ["usability", "Usability or accessibility"],
  ["other", "Other"],
];
const MAX = 1000;

export default function Feedback() {
  const { t } = useSettings();
  const { user } = useAuth();
  const { notify } = useToast();
  const [form, setForm] = useState({ category: "recognition", message: "", sessionId: new URLSearchParams(window.location.search).get("session") || "" });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [failure, setFailure] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    const formElement = e.currentTarget;
    const errs = {};
    if (!form.message.trim()) errs.message = t("required");
    else if (form.message.trim().length < 10) errs.message = t("Please describe the issue in at least 10 characters.");
    setErrors(errs);
    if (Object.keys(errs).length) { formElement.querySelector("textarea")?.focus(); return; }
    setBusy(true); setFailure("");
    try {
      await feedbackService.submit(user.id, form);
      setSent(true);
      setForm({ category: form.category, message: "", sessionId: "" });
      notify(t("Thank you. Your feedback was submitted."), "success");
    } catch (err) {
      setFailure(err.code === "not_configured" || err.code === "network" ? t("The feedback service is not connected. Your message was not sent; please try again later.") : t(err.message || "Submission failed."));
    } finally { setBusy(false); }
  };

  return (
    <div className="stack" style={{ gap: 20, maxWidth: 760 }}>
      <div className="page-head">
        <div>
          <h1>{t("feedback")}</h1>
          <p>{t("Report a wrong translation or a problem. Feedback helps the team review the vocabulary and the application.")}</p>
        </div>
      </div>
      {DEV_MOCKS && <Alert type="warning" title={t("Development storage")}>{t("In development mock mode, feedback is saved in this browser only.")}</Alert>}
      {sent && <Alert type="success" title={t("Feedback submitted")}>{t("Thank you. You can send another message below.")}</Alert>}
      {failure && <Alert type="error">{failure}</Alert>}
      <form className="card stack feedback-form" onSubmit={submit} noValidate>
        <div className="card-head"><h2 className="row"><MessageSquare size={20} aria-hidden="true" />{t("Send feedback")}</h2></div>
        <FormField label={t("Category")} id="fb-cat">
          <select id="fb-cat" className="select" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
            {CATEGORIES.map(([v, l]) => <option key={v} value={v}>{t(l)}</option>)}
          </select>
        </FormField>
        <FormField label={t("Message")} id="fb-msg" error={errors.message} hint={<bdi>{form.message.length} / {MAX}</bdi>}>
          <textarea id="fb-msg" className="textarea" dir="auto" rows={6} maxLength={MAX} value={form.message} onChange={(e) => { setSent(false); setForm({ ...form, message: e.target.value }); }} aria-invalid={Boolean(errors.message)} aria-describedby={errors.message ? "fb-msg-error" : "fb-msg-hint"} placeholder={t("What happened, and what did you expect?")} />
        </FormField>
        <FormField label={t("Session reference (optional)")} id="fb-ses" hint={t("Do not include passwords or personal details.")}>
          <input id="fb-ses" className="input" aria-describedby="fb-ses-hint" value={form.sessionId} onChange={(e) => setForm({ ...form, sessionId: e.target.value })} />
        </FormField>
        <div className="row" style={{ justifyContent: "flex-end" }}>
          <button className="btn btn-primary" disabled={busy}>{busy ? <Loader2 size={18} className="spin" /> : <Send size={18} className="flip-rtl" />}{t("submit")}</button>
        </div>
      </form>
    </div>
  );
}
