// One to one video call with subtitles and avatar panel (SRS FR 24 to FR 26, FR 50, UI 07, CI 03).
// Media is real (getUserMedia + RTCPeerConnection). The call is only shown as connected when the peer
// connection reports it. Captions and avatar items arrive only from the backend through signaling.
import { useEffect, useState } from "react";
import { Phone, PhoneIncoming, RefreshCw, UserRound, Wifi, WifiOff, Video } from "lucide-react";
import VideoCallControls from "../components/VideoCallControls.jsx";
import SubtitlePanel from "../components/SubtitlePanel.jsx";
import PslAvatarViewer from "../components/PslAvatarViewer.jsx";
import Modal from "../components/Modal.jsx";
import { Alert } from "../components/Feedback.jsx";
import { StateBadge } from "../components/StatusBadge.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { useAuth } from "../contexts/AuthContext.jsx";
import { useWebRTCCall } from "../hooks/useWebRTCCall.js";
import { MEDIA_ERROR_TEXT } from "../hooks/useMediaDevices.js";
import { formatDuration, participantName } from "../utils/format.js";
import { validateEmail } from "../utils/validation.js";

const SIGNAL_TEXT = { notConfigured: ["gray", "Calling unavailable"], connecting: ["blue", "Connecting calling service"], connected: ["green", "Calling service connected"], disconnected: ["amber", "Calling service disconnected"], failed: ["red", "Calling service unavailable"] };
const CALL_TEXT = { idle: ["gray", "No active call"], calling: ["blue", "Calling"], incoming: ["blue", "Incoming call"], connecting: ["blue", "Connecting media"], connected: ["green", "Connected"], ended: ["gray", "Call ended"], failed: ["red", "Connection failed"] };

function useTicker(startedAt) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!startedAt) return; const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, [startedAt]);
  return startedAt ? Math.floor((now - startedAt) / 1000) : 0;
}

export default function VideoCall() {
  const { settings, t } = useSettings();
  const { user } = useAuth();
  const call = useWebRTCCall();
  const [to, setTo] = useState("");
  const [toError, setToError] = useState("");
  const [requestingMedia, setRequestingMedia] = useState(false);
  const seconds = useTicker(call.callState === "connected" ? call.startedAt : null);
  const deafProfile = user?.profile === "deaf";
  const inCall = ["calling", "connecting", "connected"].includes(call.callState);
  const [sTone, sText] = SIGNAL_TEXT[call.signalState] || SIGNAL_TEXT.disconnected;
  const [cTone, cText] = CALL_TEXT[call.callState] || CALL_TEXT.idle;

  const placeCall = async (e) => {
    e.preventDefault();
    const err = validateEmail(to);
    if (err) { setToError(t(err)); return; }
    setToError("");
    setRequestingMedia(true);
    try { await call.startCall(to.trim()); }
    finally { setRequestingMedia(false); }
  };

  const preview = async () => {
    if (call.hasLocalMedia) {
      call.stopLocalMedia();
      return;
    }
    setRequestingMedia(true);
    try { await call.ensureLocal(); }
    finally { setRequestingMedia(false); }
  };

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="page-head">
        <div>
          <h1>{t("videoCall")}</h1>
          <p>{t("Call another registered user by email. Captions appear below or beside the video.")}</p>
        </div>
      </div>

      <div className="row">
        {call.signalState !== "notConfigured" && <span role="status"><StateBadge tone={sTone}>{call.signalState === "connected" ? <Wifi size={14} /> : <WifiOff size={14} />} {t(sText)}</StateBadge></span>}
        <span role="status"><StateBadge tone={cTone}>{t(cText)}</StateBadge></span>
        {["disconnected", "failed"].includes(call.signalState) && <button className="btn btn-ghost btn-sm" onClick={call.reconnectSignal}><RefreshCw size={14} />{t("Reconnect")}</button>}
      </div>

      {call.signalState === "notConfigured" && (
        <Alert type="info" title={t("Calling unavailable")}>
          {t("Calling is currently unavailable. You can still test your camera and microphone.")}
        </Alert>
      )}
      {call.mediaError && <Alert type="error" title={t("Camera or microphone problem")}>{t(MEDIA_ERROR_TEXT[call.mediaError] || MEDIA_ERROR_TEXT.unknown)}</Alert>}
      {call.message && <Alert type={call.callState === "failed" ? "error" : "info"}>{t(call.message)}</Alert>}

      <div className="call-grid">
        <div className="card stack">
          <div className="call-stage" hidden={!inCall}>
            <video ref={call.remoteVideo} playsInline aria-label={t("Remote participant video")} style={{ display: call.callState === "connected" ? "block" : "none" }} />
            {call.callState !== "connected" && (
              <div>
                <UserRound size={64} aria-hidden="true" />
                <div style={{ marginTop: 6 }}>{call.callState === "calling" ? <>{t("Calling")} <bdi>{to}</bdi></> : call.callState === "connecting" ? t("Connecting media") : t("Remote participant video appears here")}</div>
              </div>
            )}
            {call.callState === "connected" && <div className="top-left"><span className="pill-dark"><span className="live-dot" /><bdi>{formatDuration(seconds, settings.uiLanguage)}</bdi></span></div>}
          </div>
          <div className="call-self" hidden={!call.hasLocalMedia && !inCall}>
            <video ref={call.localVideo} playsInline muted aria-label={t("Your camera")} />
            <div className="stack">
              <strong>{t("Your camera")}</strong>
              <small className="muted">{t(call.camOn ? "Camera on" : "Camera off")} · {t(call.micOn ? "Microphone on" : "Microphone muted")}</small>
            </div>
          </div>
          {(call.hasLocalMedia || inCall) && <VideoCallControls micOn={call.micOn} camOn={call.camOn} onMic={call.toggleMic} onCam={call.toggleCam} onEnd={call.hangup} canEnd={inCall} />}
          {!inCall && (
            <form className="row filter-bar" onSubmit={placeCall} noValidate>
              <div style={{ flex: "1 1 12rem", minWidth: 0 }}>
                <label className="label" htmlFor="call-to">{t("Email of the person to call")}</label>
                <input id="call-to" className="input ltr" type="email" autoComplete="email" value={to} onChange={(e) => setTo(e.target.value)} aria-invalid={Boolean(toError)} aria-describedby={toError ? "call-to-error" : undefined} />
                {toError && <div id="call-to-error" className="field-error" role="alert">{toError}</div>}
              </div>
              <button type="button" className="btn btn-secondary" onClick={preview} disabled={requestingMedia}><Video size={18} />{t(call.hasLocalMedia ? "Stop preview" : "Test camera")}</button>
              <button className="btn btn-primary" disabled={requestingMedia || call.signalState !== "connected"}><Phone size={18} />{t("startCall")}</button>
            </form>
          )}
        </div>

        <div className="stack">
          <div className="card"><SubtitlePanel captions={call.captions} connected={call.callState === "connected"} /></div>
          {deafProfile ? (
            <div className="card">
              <div className="output-label">{t("pslPanel")}</div>
              <PslAvatarViewer items={call.avatarItems} connected={call.avatarItems.length > 0} compact />
            </div>
          ) : null}
        </div>
      </div>

      <Modal open={call.callState === "incoming" && Boolean(call.incoming)} title={t("incomingCall")} onClose={call.reject}
        actions={<><button className="btn btn-danger" onClick={call.reject}>{t("reject")}</button><button className="btn btn-success" onClick={call.accept}><PhoneIncoming size={18} />{t("accept")}</button></>}>
        <p role="status" style={{ margin: 0 }}>{t("Caller")}: <strong><bdi>{participantName(call.incoming?.fromName) || participantName(call.incoming?.from) || t("A user")}</bdi></strong></p>
      </Modal>
    </div>
  );
}
