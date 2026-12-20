// One to one call using WebRTC peer connections and the signaling client (SRS FR 24 to FR 26, CI 03).
// The call is shown as connected only when the RTCPeerConnection actually reports "connected".
import { useCallback, useEffect, useRef, useState } from "react";
import { ICE_SERVERS } from "../config/api.js";
import { SignalingClient } from "../services/signalingService.js";
import { mediaErrorKey } from "./useMediaDevices.js";

export function useWebRTCCall() {
  const signaling = useRef(null);
  const pcRef = useRef(null);
  const localStream = useRef(null);
  const mediaRequest = useRef(null);
  const localVideo = useRef(null);
  const remoteVideo = useRef(null);
  const callIdRef = useRef(null);
  const pendingIce = useRef([]);

  const [signalState, setSignalState] = useState("disconnected");
  const [callState, setCallState] = useState("idle"); // idle | calling | incoming | connecting | connected | ended | failed
  const [incoming, setIncoming] = useState(null);
  const [hasLocalMedia, setHasLocalMedia] = useState(false);
  const [mediaError, setMediaError] = useState(null);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [captions, setCaptions] = useState([]);
  const [avatarItems, setAvatarItems] = useState([]);
  const [startedAt, setStartedAt] = useState(null);
  const [message, setMessage] = useState("");

  const ensureLocal = useCallback(() => {
    if (localStream.current) return Promise.resolve(localStream.current);
    if (mediaRequest.current) return mediaRequest.current;
    const pending = Promise.resolve().then(() => navigator.mediaDevices.getUserMedia({ video: true, audio: true }))
      .then(stream => {
        if (mediaRequest.current !== pending) {
          stream.getTracks().forEach(track => track.stop());
          return null;
        }
        localStream.current = stream;
        if (localVideo.current) {
          localVideo.current.srcObject = stream;
          localVideo.current.play().catch(() => {});
        }
        setHasLocalMedia(true);
        setMediaError(null);
        return stream;
      }).catch(error => {
        if (mediaRequest.current === pending) setMediaError(mediaErrorKey(error));
        return null;
      }).finally(() => {
        if (mediaRequest.current === pending) mediaRequest.current = null;
      });
    mediaRequest.current = pending;
    return pending;
  }, []);

  const stopLocalMedia = useCallback(() => {
    mediaRequest.current = null;
    localStream.current?.getTracks().forEach(track => track.stop());
    localStream.current = null;
    if (localVideo.current) localVideo.current.srcObject = null;
    setHasLocalMedia(false);
    setCamOn(true);
    setMicOn(true);
  }, []);

  const closePeer = useCallback(() => {
    try { pcRef.current?.close(); } catch { /* ignore */ }
    pcRef.current = null;
    pendingIce.current = [];
    if (remoteVideo.current) remoteVideo.current.srcObject = null;
  }, []);

  const createPeer = useCallback(async () => {
    const stream = await ensureLocal();
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    stream?.getTracks().forEach((t) => pc.addTrack(t, stream));
    pc.onicecandidate = (e) => { if (e.candidate) signaling.current?.send({ type: "ice", callId: callIdRef.current, candidate: e.candidate }); };
    pc.ontrack = (e) => { if (remoteVideo.current && e.streams[0]) { remoteVideo.current.srcObject = e.streams[0]; remoteVideo.current.play().catch(() => {}); } };
    pc.onconnectionstatechange = () => {
      const s = pc.connectionState;
      if (s === "connected") { setCallState("connected"); setStartedAt(Date.now()); setMessage(""); }
      if (s === "failed") { setCallState("failed"); setMessage("The call connection failed. Check your network and try again."); }
      if (s === "disconnected") setMessage("Connection interrupted. Waiting to reconnect.");
    };
    pcRef.current = pc;
    return pc;
  }, [ensureLocal]);

  const flushIce = useCallback(async () => {
    const pc = pcRef.current;
    if (!pc?.remoteDescription) return;
    for (const c of pendingIce.current) { try { await pc.addIceCandidate(c); } catch { /* ignore */ } }
    pendingIce.current = [];
  }, []);

  const endLocal = useCallback((reason = "") => {
    closePeer();
    stopLocalMedia();
    setCallState("ended");
    setStartedAt(null);
    setIncoming(null);
    callIdRef.current = null;
    if (reason) setMessage(reason);
  }, [closePeer, stopLocalMedia]);

  useEffect(() => {
    const sc = new SignalingClient();
    signaling.current = sc;
    const offs = [
      sc.on("state", ({ state }) => setSignalState(state)),
      sc.on("incoming", (m) => { callIdRef.current = m.callId; setIncoming(m); setCaptions([]); setAvatarItems([]); setCallState("incoming"); }),
      sc.on("accepted", async (m) => {
        callIdRef.current = m.callId;
        setCallState("connecting");
        const pc = await createPeer();
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        sc.send({ type: "offer", callId: m.callId, sdp: pc.localDescription });
      }),
      sc.on("offer", async (m) => {
        const pc = pcRef.current || (await createPeer());
        await pc.setRemoteDescription(m.sdp);
        await flushIce();
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sc.send({ type: "answer", callId: m.callId, sdp: pc.localDescription });
      }),
      sc.on("answer", async (m) => { await pcRef.current?.setRemoteDescription(m.sdp); await flushIce(); }),
      sc.on("ice", async (m) => {
        const pc = pcRef.current;
        if (pc?.remoteDescription) { try { await pc.addIceCandidate(m.candidate); } catch { /* ignore */ } }
        else pendingIce.current.push(m.candidate);
      }),
      sc.on("rejected", () => endLocal("The call was declined.")),
      sc.on("unavailable", () => endLocal("The user is offline or did not answer.")),
      sc.on("hangup", () => endLocal("The other participant ended the call.")),
      sc.on("caption", (m) => {
        if (typeof m.text === "string") setCaptions((c) => [...c.slice(-49), { id: `${Date.now()}-${c.length}`, from: m.from, text: m.text, source: m.source, time: Date.now() }]);
      }),
      sc.on("avatar", (m) => setAvatarItems(m.items || [])),
    ];
    setSignalState(sc.state);
    sc.connect();
    return () => { offs.forEach((off) => off()); sc.disconnect(); closePeer(); stopLocalMedia(); };
  }, [createPeer, flushIce, endLocal, closePeer, stopLocalMedia]);

  const startCall = useCallback(async (to) => {
    setMessage("");
    const s = await ensureLocal();
    if (!s) return false;
    if (!signaling.current?.send({ type: "call", to })) { setMessage("The signaling server is not connected, so the call cannot be placed."); return false; }
    setCaptions([]);
    setAvatarItems([]);
    setCallState("calling");
    return true;
  }, [ensureLocal]);

  const accept = useCallback(async () => {
    const s = await ensureLocal();
    if (!s) { signaling.current?.send({ type: "reject", callId: callIdRef.current }); endLocal("Camera or microphone permission is needed to answer."); return; }
    setCallState("connecting");
    await createPeer();
    signaling.current?.send({ type: "accept", callId: callIdRef.current });
    setIncoming(null);
  }, [ensureLocal, createPeer, endLocal]);

  const reject = useCallback(() => { signaling.current?.send({ type: "reject", callId: callIdRef.current }); endLocal(""); setCallState("idle"); }, [endLocal]);

  const hangup = useCallback(() => { if (callIdRef.current) signaling.current?.send({ type: "hangup", callId: callIdRef.current }); endLocal("Call ended."); }, [endLocal]);

  const toggleMic = useCallback(() => {
    const tracks = localStream.current?.getAudioTracks() || [];
    const next = !micOn;
    tracks.forEach((t) => { t.enabled = next; });
    setMicOn(next);
  }, [micOn]);
  const toggleCam = useCallback(() => {
    const tracks = localStream.current?.getVideoTracks() || [];
    const next = !camOn;
    tracks.forEach((t) => { t.enabled = next; });
    setCamOn(next);
  }, [camOn]);

  const reconnectSignal = useCallback(() => signaling.current?.connect(), []);

  return { localVideo, remoteVideo, signalState, callState, incoming, mediaError, hasLocalMedia, micOn, camOn, captions, avatarItems, startedAt, message, ensureLocal, stopLocalMedia, startCall, accept, reject, hangup, toggleMic, toggleCam, reconnectSignal };
}
