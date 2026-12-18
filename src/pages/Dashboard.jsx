import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ScanFace, Type, Mic, Video, History as HistoryIcon, Settings, ShieldCheck, UserRound, Database } from "lucide-react";
import DashboardCard from "../components/DashboardCard.jsx";
import { AvailabilityBadge, StateBadge } from "../components/StatusBadge.jsx";
import { useAuth } from "../contexts/AuthContext.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { checkRecognitionBackend } from "../services/recognitionService.js";
import { speechRecognitionSupported, speechSynthesisSupported } from "../services/speechService.js";
import { mediaSupported } from "../hooks/useMediaDevices.js";
import { SIGNALING_URL, DEV_MOCKS } from "../config/api.js";

export default function Dashboard() {
  const { user } = useAuth();
  const { settings, t } = useSettings();
  const [backend, setBackend] = useState({ checking: true });
  const deaf = user?.profile === "deaf";

  useEffect(() => {
    let alive = true;
    checkRecognitionBackend().then((r) => alive && setBackend({ checking: false, ...r }));
    return () => { alive = false; };
  }, []);

  const cards = [
    { key: "recognition", icon: ScanFace, to: "/app/recognition", availability: "model", text: t("Sign in front of your camera. Accepted signs appear as text, with a sentence at the end of each phrase.") },
    { key: "textToSign", icon: Type, to: "/app/text-to-sign", availability: "backend", text: t("Type Urdu or English and view the matching PSL signs through the avatar.") },
    { key: "voiceToSign", icon: Mic, to: "/app/voice-to-sign", availability: "browser", text: t("Speak one sentence, check the transcript, then translate it to PSL signs.") },
    { key: "videoCall", icon: Video, to: "/app/video-call", availability: "backend", text: deaf ? t("Call another user. You see subtitles and an avatar panel for incoming speech.") : t("Call another user. You see subtitles for the other person's signs and speech.") },
  ];
  // The Deaf or Hard of Hearing dashboard puts signing and calls first; the Hearing dashboard puts typing and voice first.
  const ordered = deaf ? cards : [cards[1], cards[2], cards[3], cards[0]];

  const statusRows = [
    { label: t("Camera and microphone access"), tone: mediaSupported() ? "green" : "red", text: mediaSupported() ? t("Supported by this browser") : t("Not supported") },
    { label: t("AI recognition model"), tone: backend.checking ? "gray" : backend.connected ? "green" : "amber", text: backend.checking ? t("Checking...") : backend.connected ? t("Connected") : t("Not connected") },
    { label: t("Browser speech recognition"), tone: speechRecognitionSupported() ? "blue" : "gray", text: speechRecognitionSupported() ? t("Available (consent required)") : t("Not available") },
    { label: t("Browser speech output"), tone: speechSynthesisSupported() ? "blue" : "gray", text: speechSynthesisSupported() ? "Available" : t("Not available") },
    { label: t("Call signaling server"), tone: SIGNALING_URL ? "blue" : "amber", text: SIGNALING_URL ? t("Configured") : t("Not configured") },
    { label: t("Reviewed avatar animations"), tone: "amber", text: t("Not connected") },
  ];

  return (
    <div className="stack" style={{ gap: 22 }}>
      <section className="hero-card">
        <div>
          <h1>{t("welcomeBack")}, {user?.name?.split(" ")[0]}</h1>
          <p>{deaf ? t("Your visual first dashboard. Start signing, or reply to messages through the avatar.") : t("Your subtitle focused dashboard. Type or speak, and read what PSL users sign.")}</p>
        </div>
        <div className="row">
          <Link className="btn btn-primary" to={deaf ? "/app/recognition" : "/app/text-to-sign"}>{deaf ? t("startRecognition") : t("textToSign")}</Link>
          <Link className="btn btn-secondary" to="/app/video-call">{t("startCall")}</Link>
        </div>
      </section>

      {DEV_MOCKS && <div className="alert alert-warning"><ShieldCheck size={18} /><div>Development mock mode is on. No real recognition, translation, speech provider or call service is connected.</div></div>}

      <section>
        <div className="row-between" style={{ marginBottom: 12 }}>
          <h2>{t("quickActions")}</h2>
        </div>
        <div className="grid grid-4">
          {ordered.map((c) => <DashboardCard key={c.key} icon={c.icon} title={t(c.key)} text={t(c.text)} to={c.to} availability={c.availability} cta={t("open")} />)}
        </div>
      </section>

      <section className="grid grid-main">
        <div className="card">
          <div className="card-head"><h2>{t("featureStatus")}</h2><AvailabilityBadge kind="working" /></div>
          <ul className="status-list">
            {statusRows.map((r) => <li key={r.label}><span>{t(r.label)}</span><StateBadge tone={r.tone}>{t(r.text)}</StateBadge></li>)}
            <li><span className="row" style={{ gap: 8 }}><Database size={16} aria-hidden="true" />{t("In app dataset management")}</span><AvailabilityBadge kind="deferred" /></li>
          </ul>
        </div>
        <div className="stack">
          <div className="card">
            <div className="card-head"><h3>{t("Your account")}</h3><Link to="/app/profile" className="btn btn-ghost btn-sm"><UserRound size={16} />{t("profile")}</Link></div>
            <ul className="status-list">
              <li><span>{t("communicationProfile")}</span><strong>{deaf ? t("profileDeaf") : t("profileHearing")}</strong></li>
              <li><span>{t("language")}</span><strong>{settings.outputLanguage === "ur" ? "اردو" : "English"}</strong></li>
              <li><span>{t("Save translation history")}</span><StateBadge tone={settings.saveHistory ? "green" : "gray"}>{settings.saveHistory ? t("On") : t("Off")}</StateBadge></li>
            </ul>
          </div>
          <div className="card">
            <div className="row" style={{ gap: 10, marginBottom: 6 }}><ShieldCheck size={20} color="var(--green)" /><h3 style={{ margin: 0 }}>{t("Privacy")}</h3></div>
            <p className="muted" style={{ margin: 0, fontSize: "0.92rem" }}>{t("Camera video, landmarks and audio are never stored. History is off unless you turn it on, and you can delete it at any time.")}</p>
            <div className="row" style={{ marginTop: 12 }}>
              <Link to="/app/history" className="btn btn-secondary btn-sm"><HistoryIcon size={16} />{t("history")}</Link>
              <Link to="/app/settings" className="btn btn-secondary btn-sm"><Settings size={16} />{t("settings")}</Link>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
