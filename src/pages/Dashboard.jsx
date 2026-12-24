import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ScanFace, Type, Mic, Video, Settings, Shield } from "lucide-react";
import DashboardCard from "../components/DashboardCard.jsx";
import { useAuth } from "../contexts/AuthContext.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { checkRecognitionBackend } from "../services/recognitionService.js";
import { speechRecognitionSupported } from "../services/speechService.js";
import { SIGNALING_URL } from "../config/api.js";

const actions = {
  textToSign: { icon: Type, tone: "mint", path: "text-to-sign", action: "Write a message", copy: "Turn supported words into avatar signs." },
  voiceToSign: { icon: Mic, tone: "lavender", path: "voice-to-sign", action: "Start dictation", copy: "Speak and edit your transcript before signing." },
  recognition: { icon: ScanFace, tone: "blue", path: "recognition", action: "Open camera", copy: "Translate signs into text with your camera." },
  videoCall: { icon: Video, tone: "peach", path: "video-call", action: "Open calling", copy: "Call another registered user." },
};

export default function Dashboard() {
  const { user } = useAuth();
  const { settings, t } = useSettings();
  const [recognition, setRecognition] = useState(null);

  useEffect(() => {
    if (!SIGNALING_URL) return;
    let active = true;
    checkRecognitionBackend().then(result => { if (active) setRecognition(result.connected); });
    return () => { active = false; };
  }, []);

  const unavailable = {
    recognition: !SIGNALING_URL || recognition === false ? "Live recognition unavailable" : null,
    videoCall: SIGNALING_URL ? null : "Calling unavailable",
  };
  const canDictate = speechRecognitionSupported();
  const notes = {
    recognition: SIGNALING_URL && recognition === null ? "Checking recognition" : null,
    voiceToSign: canDictate ? null : "Typing is available",
  };

  return (
    <div className="dashboard">
      <section className="dashboard-welcome">
        <div className="dashboard-welcome-copy">
          <h1>{t("welcomeBack")}, <bdi>{user?.name?.split(" ")[0]}</bdi></h1>
          <p>{t("How would you like to communicate today?")}</p>
        </div>
        <img src="/dashboard-signing.webp" width="900" height="425" alt="" />
      </section>
      <section aria-labelledby="communication-actions">
        <h2 id="communication-actions">{t("quickActions")}</h2>
        <div className="dashboard-actions">
          {Object.entries(actions).map(([key, { icon, tone, path, action, copy }]) => {
            const typingOnly = key === "voiceToSign" && !canDictate;
            return <DashboardCard key={key} icon={icon} tone={tone} title={t(key)} text={t(typingOnly ? "Edit a transcript before translating it." : copy)}
              to={`/app/${path}`} note={notes[key] && t(notes[key])} unavailable={unavailable[key] && t(unavailable[key])}
              cta={t(typingOnly ? "Dictate or type" : action)} unavailableLabel={t("Unavailable")} />;
          })}
        </div>
      </section>
      <section className="dashboard-history" aria-labelledby="dashboard-history">
        <span className="dashboard-feature-icon tone-mint"><Shield size={23} aria-hidden="true" /></span>
        <div className="dashboard-history-copy">
          <div className="dashboard-history-heading">
            <h2 id="dashboard-history">{t("Translation history")}</h2>
            <span className={`badge badge-${settings.saveHistory ? "green" : "gray"}`}>{t(settings.saveHistory ? "On" : "Off")}</span>
          </div>
          <p>{t(settings.saveHistory ? "Translation history is on." : "Your translations aren’t being saved.")}</p>
        </div>
        <Link to="/app/settings" className="btn btn-secondary"><Settings size={18} aria-hidden="true" />{t("Manage settings")}</Link>
      </section>
    </div>
  );
}
