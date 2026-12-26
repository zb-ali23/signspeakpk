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
  const outgoingRequest = useRef(null);
  const pendingIce = useRef([]);
  const expectedDescription = useRef(null);
  const phase = useRef("idle");
  const deadline = useRef(null);
  const removeTrackListeners = useRef(null);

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

  const transition = useCallback((next) => {
    phase.current = next;
    setCallState(next);
  }, []);

  const stopLocalMedia = useCallback(() => {
    mediaRequest.current = null;
    removeTrackListeners.current?.();
    removeTrackListeners.current = null;
    localStream.current?.getTracks().forEach(track => track.stop());
    localStream.current = null;
    if (localVideo.current) localVideo.current.srcObject = null;
    setHasLocalMedia(false);
    setCamOn(true);
    setMicOn(true);
  }, []);

  const closePeer = useCallback(() => {
    clearTimeout(deadline.current);
    const peer = pcRef.current;
    pcRef.current = null;
    pendingIce.current = [];
    expectedDescription.current = null;
    peer?.close();
    if (remoteVideo.current) remoteVideo.current.srcObject = null;
  }, []);

  const endLocal = useCallback((reason = "", next = "ended") => {
    callIdRef.current = null;
    outgoingRequest.current = null;
    closePeer();
    stopLocalMedia();
    transition(next);
    setStartedAt(null);
    setIncoming(null);
    setMessage(reason);
  }, [closePeer, stopLocalMedia, transition]);

  const fail = useCallback(() => {
    if (callIdRef.current) signaling.current?.send({ type: "hangup", callId: callIdRef.current });
    endLocal("The call connection failed. Check your network and try again.", "failed");
  }, [endLocal]);

  const expire = useCallback((delay) => {
    clearTimeout(deadline.current);
    deadline.current = setTimeout(fail, delay);
  }, [fail]);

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
        const ended = () => {
          if (localStream.current !== stream) return;
          if (["calling", "accepting", "connecting", "connected"].includes(phase.current)) fail();
          else stopLocalMedia();
          setMediaError("deviceNotFound");
        };
        const tracks = stream.getTracks();
        tracks.forEach(track => track.addEventListener("ended", ended));
        removeTrackListeners.current = () => tracks.forEach(track => track.removeEventListener("ended", ended));
        if (localVideo.current) {
          localVideo.current.srcObject = stream;
          localVideo.current.play().catch(() => {});
        }
        setHasLocalMedia(true);
        setMediaError(null);
        return stream;
      }).catch(error => {
        if (mediaRequest.current === pending) {
          stopLocalMedia();
          setMediaError(mediaErrorKey(error));
        }
        return null;
      }).finally(() => {
        if (mediaRequest.current === pending) mediaRequest.current = null;
      });
    mediaRequest.current = pending;
    return pending;
  }, [fail, stopLocalMedia]);

  // Signaling can use an approved stream, but only UI actions can acquire one.
  const createPeer = useCallback((stream, id) => {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    pcRef.current = pc;
    stream.getTracks().forEach((t) => pc.addTrack(t, stream));
    pc.onicecandidate = (e) => {
      if (pcRef.current === pc && e.candidate && !signaling.current?.send({ type: "ice", callId: id, candidate: e.candidate })) fail();
    };
    pc.ontrack = (e) => {
      if (pcRef.current === pc && remoteVideo.current && e.streams[0]) {
        remoteVideo.current.srcObject = e.streams[0];
        remoteVideo.current.play().catch(() => {});
      }
    };
    pc.onconnectionstatechange = () => {
      if (pcRef.current !== pc) return;
      const s = pc.connectionState;
      if (s === "connected") {
        clearTimeout(deadline.current);
        transition("connected");
        setStartedAt((start) => start ?? Date.now());
        setMessage("");
      }
      if (s === "failed" || s === "closed") fail();
      if (s === "disconnected") {
        setMessage("Connection interrupted. Waiting to reconnect.");
        expire(10000);
      }
    };
    return pc;
  }, [expire, fail, transition]);

  const flushIce = useCallback(async (pc) => {
    const queued = pendingIce.current;
    pendingIce.current = [];
    for (const candidate of queued) {
      if (pcRef.current !== pc) return;
      try { await pc.addIceCandidate(candidate); } catch { /* Ignore unusable candidates. */ }
    }
  }, []);

  useEffect(() => {
    const sc = new SignalingClient();
    signaling.current = sc;
    const validId = (id) => typeof id === "string" && id.length > 0 && id.length <= 128;
    const matches = (id) => validId(id) && id === callIdRef.current;
    const mediaCall = (id) => matches(id) && ["connecting", "connected"].includes(phase.current);
    const matchesOutgoing = (message) => phase.current === "calling" &&
      outgoingRequest.current !== null && message.requestId === outgoingRequest.current;
    const onDescription = (type) => async (m) => {
      const pc = pcRef.current;
      if (!pc || !mediaCall(m.callId) || expectedDescription.current !== type) return;
      expectedDescription.current = null;
      try {
        await pc.setRemoteDescription(m.sdp);
        await flushIce(pc);
        if (type !== "offer" || pcRef.current !== pc) return;
        await pc.setLocalDescription(await pc.createAnswer());
        if (pcRef.current === pc && !sc.send({ type: "answer", callId: m.callId, sdp: pc.localDescription })) fail();
      } catch {
        if (pcRef.current === pc) fail();
      }
    };
    const offs = [
      sc.on("state", ({ state }) => {
        setSignalState(state);
        if (["disconnected", "failed"].includes(state) &&
            ["dialing", "calling", "incoming", "accepting", "connecting", "connected"].includes(phase.current)) fail();
      }),
      sc.on("incoming", (m) => {
        if (!validId(m.callId) || !["idle", "ended", "failed"].includes(phase.current)) return;
        callIdRef.current = m.callId;
        setIncoming(m);
        setCaptions([]);
        setAvatarItems([]);
        transition("incoming");
      }),
      sc.on("accepted", async (m) => {
        if (!validId(m.callId) || !matchesOutgoing(m) || !localStream.current) return;
        outgoingRequest.current = null;
        callIdRef.current = m.callId;
        transition("connecting");
        expire(30000);
        try {
          const pc = createPeer(localStream.current, m.callId);
          await pc.setLocalDescription(await pc.createOffer());
          if (pcRef.current !== pc) return;
          expectedDescription.current = "answer";
          if (!sc.send({ type: "offer", callId: m.callId, sdp: pc.localDescription })) fail();
        } catch {
          if (mediaCall(m.callId)) fail();
        }
      }),
      sc.on("offer", onDescription("offer")),
      sc.on("answer", onDescription("answer")),
      sc.on("ice", async (m) => {
        if (!mediaCall(m.callId)) return;
        const pc = pcRef.current;
        if (pc?.remoteDescription) { try { await pc.addIceCandidate(m.candidate); } catch { /* ignore */ } }
        else if (pendingIce.current.length < 64) pendingIce.current.push(m.candidate);
      }),
      sc.on("rejected", (m) => {
        if (matchesOutgoing(m) || matches(m.callId)) endLocal("The call was declined.");
      }),
      sc.on("unavailable", (m) => {
        if (matchesOutgoing(m) || matches(m.callId)) endLocal("The user is offline or did not answer.");
      }),
      sc.on("hangup", (m) => { if (matches(m.callId)) endLocal("The other participant ended the call."); }),
      sc.on("caption", (m) => {
        if (mediaCall(m.callId) && typeof m.text === "string") setCaptions((c) => [...c.slice(-49), { id: `${Date.now()}-${c.length}`, from: m.from, text: m.text.slice(0, 2000), source: m.source, time: Date.now() }]);
      }),
      sc.on("avatar", (m) => {
        if (mediaCall(m.callId) && Array.isArray(m.items)) setAvatarItems(m.items.slice(0, 1000));
      }),
    ];
    setSignalState(sc.state);
    sc.connect();
    const releaseOnHide = () => {
      if (callIdRef.current) sc.send({ type: "hangup", callId: callIdRef.current });
      endLocal();
    };
    window.addEventListener("pagehide", releaseOnHide);
    return () => {
      window.removeEventListener("pagehide", releaseOnHide);
      offs.forEach((off) => off());
      if (callIdRef.current) sc.send({ type: "hangup", callId: callIdRef.current });
      sc.disconnect();
      signaling.current = null;
      callIdRef.current = null;
      outgoingRequest.current = null;
      phase.current = "idle";
      closePeer();
      stopLocalMedia();
    };
  }, [createPeer, flushIce, endLocal, closePeer, stopLocalMedia, expire, fail, transition]);

  const startCall = useCallback(async (to) => {
    if (!["idle", "ended", "failed"].includes(phase.current) || signaling.current?.state !== "connected") return false;
    const requestId = crypto.randomUUID();
    outgoingRequest.current = requestId;
    phase.current = "dialing";
    setMessage("");
    const s = await ensureLocal();
    if (phase.current !== "dialing" || outgoingRequest.current !== requestId) return false;
    if (!s) {
      outgoingRequest.current = null;
      transition("idle");
      return false;
    }
    if (!signaling.current?.send({ type: "call", to, requestId })) {
      endLocal("The signaling server is not connected, so the call cannot be placed.", "failed");
      return false;
    }
    setCaptions([]);
    setAvatarItems([]);
    transition("calling");
    expire(45000);
    return true;
  }, [endLocal, ensureLocal, expire, transition]);

  const accept = useCallback(async () => {
    if (phase.current !== "incoming" || signaling.current?.state !== "connected") return;
    const id = callIdRef.current;
    phase.current = "accepting";
    const s = await ensureLocal();
    if (phase.current !== "accepting" || callIdRef.current !== id) return;
    if (!s) {
      signaling.current?.send({ type: "reject", callId: id });
      endLocal("Camera or microphone permission is needed to answer.");
      return;
    }
    try {
      createPeer(s, id);
      expectedDescription.current = "offer";
      transition("connecting");
      setIncoming(null);
      expire(30000);
      if (!signaling.current?.send({ type: "accept", callId: id })) fail();
    } catch { fail(); }
  }, [ensureLocal, createPeer, endLocal, expire, fail, transition]);

  const reject = useCallback(() => {
    if (!["incoming", "accepting"].includes(phase.current)) return;
    signaling.current?.send({ type: "reject", callId: callIdRef.current });
    endLocal("", "idle");
  }, [endLocal]);

  const cancelMediaRequest = useCallback(() => {
    if (phase.current === "dialing") endLocal("", "idle");
    else stopLocalMedia();
  }, [endLocal, stopLocalMedia]);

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

  return { localVideo, remoteVideo, signalState, callState, incoming, mediaError, hasLocalMedia, micOn, camOn, captions, avatarItems, startedAt, message, ensureLocal, stopLocalMedia, cancelMediaRequest, startCall, accept, reject, hangup, toggleMic, toggleCam, reconnectSignal };
}
