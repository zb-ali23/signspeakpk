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
import { AvailabilityBadge, StateBadge } from "../components/StatusBadge.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { useAuth } from "../contexts/AuthContext.jsx";
import { useWebRTCCall } from "../hooks/useWebRTCCall.js";
import { MEDIA_ERROR_TEXT } from "../hooks/useMediaDevices.js";
import { formatDuration } from "../utils/format.js";
import { validateEmail } from "../utils/validation.js";

const SIGNAL_TEXT = { notConfigured: ["gray", "Signaling server not configured"], connecting: ["blue", "Connecting to signaling server"], connected: ["green", "Signaling server connected"], disconnected: ["amber", "Signaling server disconnected"], failed: ["red", "Signaling server unreachable"] };
const CALL_TEXT = { idle: ["gray", "No active call"], calling: ["blue", "Calling"], incoming: ["blue", "Incoming call"], connecting: ["blue", "Connecting media"], connected: ["green", "Connected"], ended: ["gray", "Call ended"], failed: ["red", "Connection failed"] };

function useTicker(startedAt) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!startedAt) return; const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, [startedAt]);
  return startedAt ? Math.floor((now - startedAt) / 1000) : 0;
}

export default function VideoCall() {
  const { t } = useSettings();
  const { user } = useAuth();
  const call = useWebRTCCall();
  const [to, setTo] = useState("");
  const [toError, setToError] = useState("");
  const [previewOn, setPreviewOn] = useState(false);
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
    await call.startCall(to.trim());
  };

  const preview = async () => { const s = await call.ensureLocal(); setPreviewOn(Boolean(s)); };

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div className="page-head">
        <div>
          <h1>{t("videoCall")}</h1>
          <p>Call another registered user by email. Subtitles show speech and recognized signs with the speaker's name once the services are connected.</p>
        </div>
        <div className="row"><AvailabilityBadge kind="browser" /><AvailabilityBadge kind="backend" /></div>
      </div>

      <div className="row">
        <StateBadge tone={sTone}>{call.signalState === "connected" ? <Wifi size={14} /> : <WifiOff size={14} />} {sText}</StateBadge>
        <StateBadge tone={cTone}>{cText}{call.callState === "connected" && ` · ${formatDuration(seconds)}`}</StateBadge>
        {["disconnected", "failed"].includes(call.signalState) && <button className="btn btn-ghost btn-sm" onClick={call.reconnectSignal}><RefreshCw size={14} />Reconnect</button>}
      </div>

      {call.signalState === "notConfigured" && (
        <Alert type="info" title="Calls need the signaling server">
          VITE_SIGNALING_URL is not set, so calls cannot be placed or received. You can still test your camera and microphone below.
        </Alert>
      )}
      {call.mediaError && <Alert type="error" title="Camera or microphone problem">{MEDIA_ERROR_TEXT[call.mediaError] || MEDIA_ERROR_TEXT.unknown}</Alert>}
      {call.message && <Alert type={call.callState === "failed" ? "error" : "info"}>{call.message}</Alert>}

      <div className="call-grid">
        <div className="card stack">
          <div className="call-stage">
            <video ref={call.remoteVideo} playsInline aria-label="Remote participant video" style={{ display: call.callState === "connected" ? "block" : "none" }} />
            {call.callState !== "connected" && (
              <div>
                <UserRound size={64} aria-hidden="true" />
                <div style={{ marginTop: 6 }}>{call.callState === "calling" ? `Calling ${to}` : call.callState === "connecting" ? "Connecting" : "Remote participant video appears here"}</div>
              </div>
            )}
            <div className="pip" style={{ display: previewOn || inCall ? "block" : "none" }}>
              <video ref={call.localVideo} playsInline muted aria-label="Your camera" />
            </div>
            {call.callState === "connected" && <div className="top-left"><span className="pill-dark"><span className="live-dot" />{formatDuration(seconds)}</span></div>}
          </div>
          <VideoCallControls micOn={call.micOn} camOn={call.camOn} onMic={call.toggleMic} onCam={call.toggleCam} onEnd={call.hangup} canEnd={inCall} />
          {!inCall && (
            <form className="row" onSubmit={placeCall} noValidate>
              <div style={{ flex: 1, minWidth: 220 }}>
                <label className="sr-only" htmlFor="call-to">Email of the person to call</label>
                <input id="call-to" className="input ltr" type="email" placeholder="Email of the person to call" value={to} onChange={(e) => setTo(e.target.value)} aria-invalid={Boolean(toError)} />
                {toError && <div className="field-error">{toError}</div>}
              </div>
              <button type="button" className="btn btn-secondary" onClick={preview} disabled={previewOn}><Video size={18} />Test camera</button>
              <button className="btn btn-success" disabled={call.signalState !== "connected"}><Phone size={18} />{t("startCall")}</button>
            </form>
          )}
        </div>

        <div className="stack">
          <div className="card"><SubtitlePanel captions={call.captions} connected={call.callState === "connected" && call.captions.length > 0} /></div>
          {deafProfile ? (
            <div className="card">
              <div className="output-label">{t("pslPanel")}</div>
              <PslAvatarViewer items={call.avatarItems} connected={call.avatarItems.length > 0} compact />
            </div>
          ) : (
            <p className="muted" style={{ fontSize: "0.86rem" }}>The PSL avatar panel is shown for the Deaf or Hard of Hearing profile. You can change your profile in Profile.</p>
          )}
        </div>
      </div>

      <Modal open={call.callState === "incoming" && Boolean(call.incoming)} title={t("incomingCall")} onClose={call.reject}
        actions={<><button className="btn btn-danger" onClick={call.reject}>{t("reject")}</button><button className="btn btn-success" onClick={call.accept}><PhoneIncoming size={18} />{t("accept")}</button></>}>
        <p style={{ margin: 0 }}><strong>{call.incoming?.fromName || call.incoming?.from || "A user"}</strong> is calling you.</p>
      </Modal>
    </div>
  );
}
