import { useSettings } from "../contexts/SettingsContext.jsx";
// Live webcam preview using the MediaDevices API. The video is mirrored for a natural self view.
import { forwardRef } from "react";
import { CameraOff, Camera } from "lucide-react";
import { MEDIA_ERROR_TEXT } from "../hooks/useMediaDevices.js";

const CameraPreview = forwardRef(function CameraPreview({ state, error, overlayTop, overlayBottom, label, muted = true }, ref) {
  const { t } = useSettings();
  const description = label || t("Camera preview");
  return (
    <div className="video-frame" role="group" aria-label={description}>
      <video ref={ref} playsInline muted={muted} autoPlay style={{ display: state === "on" ? "block" : "none" }} aria-label={description} />
      {state !== "on" && (
        <div className="placeholder">
          {state === "error" ? <CameraOff size={42} aria-hidden="true" /> : <Camera size={42} aria-hidden="true" />}
          <div role={state === "error" ? "alert" : "status"} style={{ marginTop: 8, color: "#cbd5e1", maxWidth: 420 }}>
            {state === "starting" && t("Starting camera...")}
            {state === "off" && t("Camera is off")}
            {state === "error" && t(MEDIA_ERROR_TEXT[error] || MEDIA_ERROR_TEXT.unknown)}
          </div>
        </div>
      )}
      {overlayTop && <div className="overlay-top">{overlayTop}</div>}
      {overlayBottom && <div className="overlay-bottom">{overlayBottom}</div>}
    </div>
  );
});
export default CameraPreview;
