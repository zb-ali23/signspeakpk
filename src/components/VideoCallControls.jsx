import { Mic, MicOff, Video, VideoOff, PhoneOff } from "lucide-react";
import { useSettings } from "../contexts/SettingsContext.jsx";

export default function VideoCallControls({ micOn, camOn, onMic, onCam, onEnd, canEnd }) {
  const { t } = useSettings();
  return (
    <div className="row" style={{ justifyContent: "center", gap: 14 }}>
      <button className={`round-btn${micOn ? "" : " off"}`} onClick={onMic} aria-pressed={!micOn} aria-label={micOn ? t("mute") : t("unmute")} title={micOn ? t("mute") : t("unmute")}>{micOn ? <Mic size={22} /> : <MicOff size={22} />}</button>
      <button className={`round-btn${camOn ? "" : " off"}`} onClick={onCam} aria-pressed={!camOn} aria-label={camOn ? t("cameraOff") : t("cameraOn")} title={camOn ? t("cameraOff") : t("cameraOn")}>{camOn ? <Video size={22} /> : <VideoOff size={22} />}</button>
      <button className="round-btn end" onClick={onEnd} disabled={!canEnd} aria-label={t("endCall")} title={t("endCall")}><PhoneOff size={22} /></button>
    </div>
  );
}
