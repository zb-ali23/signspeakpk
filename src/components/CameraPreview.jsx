import { useSettings } from "../contexts/SettingsContext.jsx";
// Live webcam preview using the MediaDevices API. The video is mirrored for a natural self view.
import { forwardRef } from "react";
import { CameraOff, Camera } from "lucide-react";
import { MEDIA_ERROR_TEXT } from "../hooks/useMediaDevices.js";

const CameraPreview = forwardRef(function CameraPreview({ state, error, overlayTop, label, muted = true }, ref) {
  const { t } = useSettings();
  const description = label || t("Camera preview");
  return (
    <div className="video-frame recognition-viewfinder" data-camera={state} role="group" aria-label={description}>
      <video ref={ref} playsInline muted={muted} autoPlay style={{ display: state === "on" ? "block" : "none" }} aria-label={description} />
      <span className="recognition-frame-corners" aria-hidden="true"><i /><i /><i /><i /></span>
      {state !== "on" && (
        <div className="placeholder">
          {state === "starting" ? <Camera size={42} aria-hidden="true" /> : <CameraOff size={42} aria-hidden="true" />}
          <div role={state === "error" ? "alert" : "status"} className="recognition-preview-message">
            {state === "starting" && t("Starting camera...")}
            {state === "off" && <>
              <strong>{t("Camera is off")}</strong>
              <span>{t("Start your camera to see a preview.")}</span>
            </>}
            {state === "error" && t(MEDIA_ERROR_TEXT[error] || MEDIA_ERROR_TEXT.unknown)}
          </div>
        </div>
      )}
      {overlayTop && <div className="overlay-top">{overlayTop}</div>}
    </div>
  );
});
export default CameraPreview;
