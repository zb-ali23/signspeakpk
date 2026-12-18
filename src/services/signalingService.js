// Call signaling client (SRS CI 02, CI 03; technology still to be confirmed, OI 05).
// Messages exchanged with the server over a WebSocket:
//   client -> server: { type: "register" } | { type: "call", to } | { type: "accept", callId } | { type: "reject", callId }
//                     { type: "offer"|"answer", callId, sdp } | { type: "ice", callId, candidate } | { type: "hangup", callId }
//   server -> client: { type: "registered", userId } | { type: "incoming", callId, from: { id, name } }
//                     { type: "accepted"|"rejected"|"unavailable"|"hangup", callId } | offer | answer | ice
//                     { type: "caption", callId, from, text, source: "sign"|"speech" } | { type: "avatar", callId, items }
// If no signaling URL is configured, connect() reports "notConfigured" and no call is ever shown as connected.
import { SIGNALING_URL } from "../config/api.js";

export class SignalingClient {
  constructor() {
    this.ws = null;
    this.listeners = new Map();
    this.state = SIGNALING_URL ? "disconnected" : "notConfigured";
  }
  on(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(fn);
    return () => this.listeners.get(type)?.delete(fn);
  }
  emit(type, payload) {
    this.listeners.get(type)?.forEach((fn) => fn(payload));
    this.listeners.get("*")?.forEach((fn) => fn({ type, ...payload }));
  }
  setState(s) { this.state = s; this.emit("state", { state: s }); }
  connect() {
    if (!SIGNALING_URL) { this.setState("notConfigured"); return; }
    if (this.ws && this.ws.readyState <= 1) return;
    this.setState("connecting");
    try {
      this.ws = new WebSocket(`${SIGNALING_URL.replace(/\/$/, "")}/call`);
    } catch {
      this.setState("failed");
      return;
    }
    this.ws.onopen = () => { this.setState("connected"); this.send({ type: "register" }); };
    this.ws.onclose = () => this.setState("disconnected");
    this.ws.onerror = () => this.setState("failed");
    this.ws.onmessage = (m) => {
      let msg;
      try { msg = JSON.parse(m.data); } catch { return; }
      if (msg && msg.type) this.emit(msg.type, msg);
    };
  }
  send(msg) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) { this.ws.send(JSON.stringify(msg)); return true; }
    return false;
  }
  disconnect() {
    try { this.ws?.close(); } catch { /* ignore */ }
    this.ws = null;
    if (this.state !== "notConfigured") this.setState("disconnected");
  }
}
