// User feedback (SRS FR 38).
import { useState } from "react";
import { Check, Hash, MessageSquare, Send, ShieldCheck } from "lucide-react";
import { FormField, TextInput } from "../components/FormControls.jsx";
import { Alert, Spinner } from "../components/Feedback.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { useAuth } from "../contexts/AuthContext.jsx";
import { useToast } from "../contexts/ToastContext.jsx";
import { feedbackService } from "../services/feedbackService.js";
import { DEV_MOCKS } from "../config/api.js";
import feedbackIllustration from "../assets/feedback-illustration.webp";
import "../styles/feedback.css";

const CATEGORIES = {
  recognition: {
    label: "Wrong or missed sign recognition",
    tips: ["The sign you used", "What the app recognized", "What you expected instead"],
    example: "I signed “water” but the app showed “tea”.",
  },
  translation: {
    label: "Text or voice translation",
    tips: ["Whether you typed or spoke", "The language and a short sample", "The translation you expected"],
    example: "I typed “good morning” in English, but the last word was missing.",
  },
  avatar: {
    label: "Avatar animation",
    tips: ["The sign or phrase you played", "Which movement was unclear", "Whether it happened again on replay"],
    example: "When I replayed “hello”, the avatar’s hand moved out of view.",
  },
  call: {
    label: "Video call or subtitles",
    tips: ["What you were doing in the call", "What went wrong with video or captions", "Whether it happened again"],
    example: "After I rejoined the call, video worked but captions stopped.",
  },
  usability: {
    label: "Usability or accessibility",
    tips: ["The page or control you used", "What you were trying to do", "What made it difficult"],
    example: "Using my keyboard, I could reach the menu but couldn’t close it.",
  },
  other: {
    label: "Other",
    tips: ["Where you noticed the issue", "What happened", "What would have helped"],
    example: "The vocabulary page went blank when I cleared my search.",
  },
};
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
  const guidance = CATEGORIES[form.category];

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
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
    <div className="feedback-page">
      <div className="page-head">
        <div>
          <h1>{t("Help improve SignSpeakPK")}</h1>
          <p>{t("Report a missed sign, an incorrect translation or an issue with the app.")}</p>
        </div>
      </div>
      {DEV_MOCKS && <Alert type="warning" title={t("Development storage")}>{t("In development mock mode, feedback is saved in this browser only.")}</Alert>}
      {sent && <Alert type="success" title={t("Feedback submitted")}>{t("Thank you. You can send another message below.")}</Alert>}
      {failure && <Alert type="error">{failure}</Alert>}
      <div className="feedback-grid">
        <form className="card feedback-form" onSubmit={submit} noValidate aria-labelledby="feedback-form-heading">
          <div className="card-head">
            <h2 className="row" id="feedback-form-heading"><MessageSquare size={22} aria-hidden="true" />{t("Send feedback")}</h2>
          </div>
          <FormField label={t("Category")} id="fb-cat">
            <select id="fb-cat" className="select" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
              {Object.entries(CATEGORIES).map(([value, { label }]) => <option key={value} value={value}>{t(label)}</option>)}
            </select>
          </FormField>
          <div className="feedback-message">
            <FormField label={t("Message")} id="fb-msg" error={errors.message}>
              <textarea id="fb-msg" className="textarea" dir="auto" rows={6} maxLength={MAX} required
                value={form.message} onChange={(e) => { setSent(false); setForm({ ...form, message: e.target.value }); }}
                aria-invalid={Boolean(errors.message)} aria-describedby={errors.message ? "fb-msg-error fb-msg-count" : "fb-msg-count"}
                placeholder={t("What happened, and what did you expect?")} />
            </FormField>
            <span id="fb-msg-count" className="field-hint feedback-count"><bdi dir="ltr">{form.message.length} / {MAX}</bdi></span>
          </div>
          <TextInput label={t("Session reference (optional)")} id="fb-ses" leadingIcon={Hash}
            aria-describedby="fb-privacy" placeholder={t("Enter a session reference")}
            value={form.sessionId} onChange={(e) => setForm({ ...form, sessionId: e.target.value })} />
          <div className="feedback-actions">
            <button className="btn btn-primary" type="submit" disabled={busy} aria-busy={busy}>
              {busy ? <Spinner /> : <Send size={18} className="flip-rtl" aria-hidden="true" />}
              {t("Submit feedback")}
            </button>
          </div>
        </form>

        <aside className="card feedback-guide" aria-labelledby="feedback-guide-heading">
          <div className="feedback-art">
            <img className="feedback-illustration" src={feedbackIllustration} alt="" width="1100" height="492" />
          </div>
          <div className="feedback-guide-content">
            <h2 id="feedback-guide-heading">{t("What to include")}</h2>
            <ul key={form.category} className="feedback-tips state-enter">
              {guidance.tips.map((tip) => (
                <li key={tip}>
                  <span className="feedback-check"><Check size={13} aria-hidden="true" /></span>{t(tip)}
                </li>
              ))}
            </ul>
            <div className="feedback-example">
              <strong>{t("Example")}</strong>
              <p key={form.category} className="state-enter">{t(guidance.example)}</p>
            </div>
            <div className="feedback-privacy">
              <ShieldCheck size={26} aria-hidden="true" />
              <div>
                <strong>{t("Protect your privacy")}</strong>
                <p id="fb-privacy">{t("Do not include passwords or personal details.")}</p>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
