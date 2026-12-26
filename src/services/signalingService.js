// Call signaling client (SRS CI 02, CI 03; technology still to be confirmed, OI 05).
// Messages exchanged with the server over a WebSocket:
//   client -> server: { type: "register" } | { type: "call", to, requestId } | { type: "accept", callId } | { type: "reject", callId }
//                     { type: "offer"|"answer", callId, sdp } | { type: "ice", callId, candidate } | { type: "hangup", callId }
//   server -> client: { type: "registered", userId } | { type: "incoming", callId, from: { id, name } }
//                     { type: "accepted"|"rejected"|"unavailable"|"hangup", callId } | offer | answer | ice
//                     { type: "caption", callId, from, text, source: "sign"|"speech" } | { type: "avatar", callId, items }
// The relay echoes requestId to the caller on accepted, rejected and unavailable responses before call binding.
// If no signaling URL is configured, connect() reports "notConfigured" and no call is ever shown as connected.
import { SIGNALING_URL } from "../config/api.js";

const MAX_FRAME_BYTES = 128 * 1024;
const MAX_BUFFER_BYTES = 512 * 1024;
const MAX_MESSAGES = 512;
const MESSAGE_WINDOW_MS = 10000;
const encoder = new TextEncoder();

const validId = (value) => typeof value === "string" && value.length > 0 && value.length <= 128;

function validMessage(message) {
  if (!message || typeof message !== "object") return false;
  const { type, callId, requestId, sdp, candidate, text, items } = message;
  switch (type) {
    case "registered": return validId(message.userId);
    case "rejected":
    case "unavailable": return validId(callId) || validId(requestId);
    case "accepted": return validId(callId) && validId(requestId);
    case "incoming":
    case "hangup": return validId(callId);
    case "offer":
    case "answer": return validId(callId) && sdp?.type === type && typeof sdp.sdp === "string" && sdp.sdp.length <= 65536;
    case "ice": return validId(callId) && typeof candidate?.candidate === "string" && candidate.candidate.length <= 4096;
    case "caption": return validId(callId) && typeof text === "string";
    case "avatar": return validId(callId) && Array.isArray(items);
    default: return false;
  }
}

export class SignalingClient {
  constructor() {
    this.ws = null;
    this.listeners = new Map();
    this.registrationTimer = null;
    this.state = SIGNALING_URL ? "disconnected" : "notConfigured";
  }
  on(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
    return () => this.listeners.get(type)?.delete(fn);
  }
  emit(type, payload) {
    this.listeners.get(type)?.forEach((fn) => fn(payload));
  }
  setState(s) { this.state = s; this.emit("state", { state: s }); }
  connect() {
    if (!SIGNALING_URL) { this.setState("notConfigured"); return; }
    if (this.ws) return;
    this.setState("connecting");
    try {
      this.ws = new WebSocket(`${SIGNALING_URL.replace(/\/$/, "")}/call`);
    } catch {
      this.setState("failed");
      return;
    }
    const socket = this.ws;
    let windowStart = performance.now();
    let messages = 0;
    const fail = () => {
      if (this.ws === socket) this.closeSocket("failed");
    };
    this.registrationTimer = setTimeout(fail, 10000);
    socket.onopen = () => {
      if (this.ws !== socket) return;
      try { socket.send(JSON.stringify({ type: "register" })); } catch { fail(); }
    };
    socket.onclose = () => {
      if (this.ws === socket) this.closeSocket("disconnected");
    };
    socket.onerror = fail;
    socket.onmessage = ({ data }) => {
      if (this.ws !== socket) return;
      const now = performance.now();
      if (now - windowStart >= MESSAGE_WINDOW_MS) {
        windowStart = now;
        messages = 0;
      }
      if (++messages > MAX_MESSAGES || typeof data !== "string" ||
          data.length > MAX_FRAME_BYTES || encoder.encode(data).length > MAX_FRAME_BYTES) {
        fail();
        return;
      }
      let message;
      try { message = JSON.parse(data); } catch { return; }
      if (!validMessage(message)) return;
      if (this.state === "connecting" && message.type === "registered") {
        clearTimeout(this.registrationTimer);
        this.setState("connected");
      } else if (this.state === "connected" && message.type !== "registered") {
        this.emit(message.type, message);
      }
    };
  }
  send(msg) {
    if (this.state !== "connected" || this.ws?.readyState !== WebSocket.OPEN) return false;
    try {
      const data = JSON.stringify(msg);
      if (data.length > MAX_FRAME_BYTES || this.ws.bufferedAmount > MAX_BUFFER_BYTES - MAX_FRAME_BYTES ||
          encoder.encode(data).length > MAX_FRAME_BYTES) return false;
      this.ws.send(data);
      return true;
    } catch { return false; }
  }
  closeSocket(state) {
    clearTimeout(this.registrationTimer);
    this.registrationTimer = null;
    const socket = this.ws;
    this.ws = null;
    if (socket) {
      socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null;
      try { socket.close(); } catch { /* Socket already closed. */ }
    }
    this.setState(state);
  }
  disconnect() {
    if (this.state !== "notConfigured") this.closeSocket("disconnected");
  }
}
