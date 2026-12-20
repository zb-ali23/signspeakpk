import { Mic, MicOff, Video, VideoOff, PhoneOff } from "lucide-react";
import { useSettings } from "../contexts/SettingsContext.jsx";

export default function VideoCallControls({ micOn, camOn, onMic, onCam, onEnd, canEnd }) {
  const { t } = useSettings();
  return (
    <div className="row" style={{ justifyContent: "center" }}>
      <button className="btn btn-secondary" type="button" onClick={onMic}>
        {micOn ? <Mic size={18} aria-hidden="true" /> : <MicOff size={18} aria-hidden="true" />}
        {t(micOn ? "mute" : "unmute")}
      </button>
      <button className="btn btn-secondary" type="button" onClick={onCam}>
        {camOn ? <Video size={18} aria-hidden="true" /> : <VideoOff size={18} aria-hidden="true" />}
        {t(camOn ? "cameraOff" : "cameraOn")}
      </button>
      <button className="btn btn-danger" type="button" onClick={onEnd} disabled={!canEnd}>
        <PhoneOff size={18} aria-hidden="true" />{t("endCall")}
      </button>
    </div>
  );
}
