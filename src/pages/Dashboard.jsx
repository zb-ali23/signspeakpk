import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ScanFace, Type, Mic, Video, History, Settings, UserRound } from "lucide-react";
import DashboardCard from "../components/DashboardCard.jsx";
import { useAuth } from "../contexts/AuthContext.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { checkRecognitionBackend } from "../services/recognitionService.js";
import { speechRecognitionSupported } from "../services/speechService.js";
import { SIGNALING_URL } from "../config/api.js";

const actions = {
  recognition: { icon: ScanFace, path: "recognition", action: "Open camera", copy: "Read recognized signs as text." },
  textToSign: { icon: Type, path: "text-to-sign", action: "Write a message", copy: "Turn supported words into avatar signs." },
  voiceToSign: { icon: Mic, path: "voice-to-sign", action: "Dictate or type", copy: "Edit a transcript before translating it." },
  videoCall: { icon: Video, path: "video-call", action: "Open calling", copy: "Call another registered user." },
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

  const keys = user?.profile === "deaf"
    ? ["recognition", "textToSign", "videoCall", "voiceToSign"]
    : ["textToSign", "voiceToSign", "recognition", "videoCall"];
  const notes = {
    recognition: !SIGNALING_URL || recognition === false ? "Live recognition unavailable" : recognition === null ? "Checking recognition" : null,
    voiceToSign: speechRecognitionSupported() ? null : "Typing is available",
    videoCall: SIGNALING_URL ? null : "Calling unavailable",
  };

  return (
    <div className="stack dashboard">
      <section className="hero-card">
        <div>
          <h1>{t("welcomeBack")}, <bdi>{user?.name?.split(" ")[0]}</bdi></h1>
          <p>{t("Choose how you want to communicate.")}</p>
        </div>
      </section>
      <section aria-labelledby="communication-actions">
        <h2 id="communication-actions">{t("quickActions")}</h2>
        <div className="grid grid-4">
          {keys.map(key => {
            const { icon, path, action, copy } = actions[key];
            return <DashboardCard key={key} icon={icon} title={t(key)} text={t(copy)} to={`/app/${path}`}
              note={notes[key] && t(notes[key])} cta={t(action)} />;
          })}
        </div>
      </section>
      <section className="card dashboard-links" aria-labelledby="dashboard-account">
        <h2 id="dashboard-account">{t("Your account")}</h2>
        <p className="muted">{t(settings.saveHistory ? "Translation history is on." : "Translation history is off.")}</p>
        <div className="row">
          <Link to="/app/history" className="btn btn-secondary"><History size={17} aria-hidden="true" />{t("history")}</Link>
          <Link to="/app/profile" className="btn btn-secondary"><UserRound size={17} aria-hidden="true" />{t("profile")}</Link>
          <Link to="/app/settings" className="btn btn-secondary"><Settings size={17} aria-hidden="true" />{t("settings")}</Link>
        </div>
      </section>
    </div>
  );
}
