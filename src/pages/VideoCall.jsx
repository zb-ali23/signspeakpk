// One to one video call with subtitles and avatar panel (SRS FR 24 to FR 26, FR 50, UI 07, CI 03).
// Media is real (getUserMedia + RTCPeerConnection). The call is only shown as connected when the peer
// connection reports it. Captions and avatar items arrive only from the backend through signaling.
import { useEffect, useRef, useState } from "react";
import { Mail, Maximize, Minimize, Phone, PhoneIncoming, RefreshCw, UserRound, Wifi, WifiOff, Video, VideoOff } from "lucide-react";
import VideoCallControls from "../components/VideoCallControls.jsx";
import SubtitlePanel from "../components/SubtitlePanel.jsx";
import CallMicrophone from "../components/CallMicrophone.jsx";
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
import "../styles/text-to-sign.css";
import "../styles/video-call.css";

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
  const mediaAction = useRef(null);
  const mediaPanel = useRef(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const seconds = useTicker(call.callState === "connected" ? call.startedAt : null);
  const deafProfile = user?.profile === "deaf";
  const inCall = ["calling", "connecting", "connected"].includes(call.callState);
  const connected = call.callState === "connected";
  const callingUnavailable = ["notConfigured", "disconnected", "failed"].includes(call.signalState);
  const localPreview = !inCall && call.hasLocalMedia && call.camOn;
  const [sTone, sText] = SIGNAL_TEXT[call.signalState] || SIGNAL_TEXT.disconnected;
  const [cTone, cText] = CALL_TEXT[call.callState] || CALL_TEXT.idle;

  useEffect(() => {
    const update = () => setFullscreen(document.fullscreenElement === mediaPanel.current);
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);

  useEffect(() => {
    if (expanded) mediaPanel.current?.scrollIntoView({ block: "start" });
  }, [expanded]);

  useEffect(() => {
    const reset = () => { mediaAction.current = null; setRequestingMedia(false); };
    window.addEventListener("pagehide", reset);
    return () => {
      mediaAction.current = null;
      window.removeEventListener("pagehide", reset);
    };
  }, []);

  const expandVideo = async () => {
    if (fullscreen) {
      await document.exitFullscreen().catch(() => {});
    } else if (expanded) {
      setExpanded(false);
    } else if (document.fullscreenEnabled && mediaPanel.current?.requestFullscreen) {
      try { await mediaPanel.current.requestFullscreen(); }
      catch { setExpanded(true); }
    } else {
      setExpanded(true);
    }
  };

  const requestMedia = async (action) => {
    if (mediaAction.current) return;
    const pending = {};
    mediaAction.current = pending;
    setRequestingMedia(true);
    try { await action(); }
    finally {
      if (mediaAction.current === pending) {
        mediaAction.current = null;
        setRequestingMedia(false);
      }
    }
  };

  const cancelMedia = () => {
    mediaAction.current = null;
    call.cancelMediaRequest();
    setRequestingMedia(false);
  };

  const placeCall = (e) => {
    e.preventDefault();
    const err = validateEmail(to);
    if (err) { setToError(t(err)); return; }
    setToError("");
    void requestMedia(() => call.startCall(to.trim()));
  };

  return (
    <div className="text-sign-page video-call-page">
      <header className="text-sign-heading">
        <h1>{t("Start a video call")}</h1>
        <p>{t("callMediaNotice")}</p>
        <div className="row">
          {call.signalState !== "notConfigured" && <span role="status"><StateBadge tone={sTone}>{call.signalState === "connected" ? <Wifi size={14} aria-hidden="true" /> : <WifiOff size={14} aria-hidden="true" />} {t(sText)}</StateBadge></span>}
          <span role="status"><StateBadge tone={cTone}>{t(cText)}</StateBadge></span>
          {["disconnected", "failed"].includes(call.signalState) && <button className="btn btn-ghost btn-sm" onClick={call.reconnectSignal}><RefreshCw size={14} aria-hidden="true" />{t("Reconnect")}</button>}
        </div>
      </header>

      {callingUnavailable && (
        <Alert type="warning">
          {t("Calling is currently unavailable. You can still test your camera and microphone.")}
        </Alert>
      )}
      {call.mediaError && <Alert type="error" title={t("Camera or microphone problem")}>{t(MEDIA_ERROR_TEXT[call.mediaError] || MEDIA_ERROR_TEXT.unknown)}</Alert>}
      {call.message && <Alert type={call.callState === "failed" ? "error" : "info"}>{t(call.message)}</Alert>}

      <div className="video-call-panels">
        <div className="card video-call-card">
          {!inCall && (
            <form onSubmit={placeCall} noValidate>
              <label className="label" htmlFor="call-to">{t("Recipient email")}</label>
              <div className="call-recipient">
                <div className="call-email-field">
                  <Mail size={18} aria-hidden="true" />
                  <input id="call-to" className="input" dir="ltr" type="email" autoComplete="email" value={to} onChange={(e) => setTo(e.target.value)}
                    placeholder={t("Enter a registered email address")} aria-invalid={Boolean(toError)} aria-describedby={toError ? "call-to-error" : undefined} />
                </div>
                <button className="btn btn-primary" disabled={requestingMedia || call.signalState !== "connected"}><Phone size={18} aria-hidden="true" />{t("startCall")}</button>
                {toError && <div id="call-to-error" className="field-error" role="alert">{toError}</div>}
              </div>
            </form>
          )}
          <div className={`call-media${inCall || localPreview ? " call-has-feed" : ""}${expanded ? " call-expanded" : ""}`} ref={mediaPanel}>
            <div className="call-media-toolbar">
              {connected && <span className="pill-dark"><span className="live-dot" aria-hidden="true" /><bdi>{formatDuration(seconds, settings.uiLanguage)}</bdi></span>}
              <button type="button" className="icon-btn call-expand" onClick={expandVideo}
                aria-label={t(fullscreen || expanded ? "Restore video size" : "Expand video")}>
                {fullscreen || expanded ? <Minimize size={20} aria-hidden="true" /> : <Maximize size={20} aria-hidden="true" />}
              </button>
            </div>
            <div className="call-viewport">
              <div className="call-stage">
                <video ref={call.remoteVideo} playsInline aria-label={t("Remote participant video")} hidden={!connected} />
                {!connected && !localPreview && (
                  <div className="call-stage-message">
                    {inCall ? <UserRound size={42} aria-hidden="true" /> : <VideoOff size={42} aria-hidden="true" />}
                    <strong role={requestingMedia ? "status" : undefined}>
                      {inCall ? (call.callState === "calling" ? <>{t("Calling")} <bdi>{to}</bdi></> : t("Connecting media")) :
                        t(requestingMedia ? "Starting camera..." : "Camera is off")}
                    </strong>
                    {requestingMedia && !inCall && (
                      <button type="button" className="btn btn-secondary" onClick={cancelMedia}>{t("Cancel camera and microphone request")}</button>
                    )}
                    {!requestingMedia && !inCall && !call.hasLocalMedia && (
                      <button type="button" className="btn btn-primary" onClick={() => void requestMedia(call.ensureLocal)}>
                        <Video size={18} aria-hidden="true" />{t("Test camera and microphone")}
                      </button>
                    )}
                  </div>
                )}
              </div>
              <div className={inCall ? "call-self" : "call-local-preview"} hidden={!(inCall || localPreview)}>
                <video ref={call.localVideo} playsInline muted aria-label={t("Your camera")} />
                {localPreview && <span className="pill-dark" role="status">{t("Camera on")}</span>}
                {inCall && <div>
                  <strong>{t("Your camera")}</strong>
                  <div className="muted">{t(call.camOn ? "Camera on" : "Camera off")}</div>
                </div>}
              </div>
            </div>
            {(call.hasLocalMedia || inCall) && <div className="call-controls">
              <VideoCallControls micOn={call.micOn} camOn={call.camOn} onMic={call.toggleMic} onCam={call.toggleCam} onEnd={call.hangup} canEnd={inCall} />
              {!inCall && <button type="button" className="btn btn-secondary" onClick={call.stopLocalMedia}>{t("Stop preview")}</button>}
            </div>}
            <CallMicrophone localVideo={call.localVideo} active={call.hasLocalMedia} micOn={call.micOn} />
          </div>
        </div>

        <div className="video-call-side">
          <div className="card video-call-card call-captions-card"><SubtitlePanel captions={call.captions} connected={connected} /></div>
          {deafProfile && (
            <PslAvatarViewer workspace items={call.avatarItems} connected={call.avatarItems.length > 0} compact
              idleHint="The avatar will sign supported phrases." />
          )}
        </div>
      </div>

      <Modal open={call.callState === "incoming" && Boolean(call.incoming)} title={t("incomingCall")} onClose={call.reject}
        actions={<><button className="btn btn-danger" onClick={call.reject}>{t("reject")}</button><button className="btn btn-success" onClick={call.accept}><PhoneIncoming size={18} />{t("accept")}</button></>}>
        <p role="status" style={{ margin: 0 }}>{t("Caller")}: <strong><bdi>{participantName(call.incoming?.fromName) || participantName(call.incoming?.from) || t("A user")}</bdi></strong></p>
        <p>{t("answerMediaNotice")}</p>
      </Modal>
    </div>
  );
}
