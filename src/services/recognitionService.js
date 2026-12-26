// Recognition service: the interface between the camera screen and the future AI backend.
// The trained CNN/LSTM models and landmark extraction run on the server (SDS 3.1, SRS CO 02, CO 03).
// Until the backend reports that a model is loaded, the screen shows "AI Recognition Model Not Connected"
// and NO labels, sentences or confidence values are produced here.
import { API_BASE_URL, SIGNALING_URL, ENDPOINTS } from "../config/api.js";
import { request } from "./http.js";

const MAX_FRAME_BYTES = 512 * 1024;
const MAX_BUFFER_BYTES = MAX_FRAME_BYTES * 2;
const CONTROL_BUFFER_BYTES = 128;
const MAX_EVENT_BYTES = 32 * 1024;
const encoder = new TextEncoder();

export const RECOGNITION_STATUS = {
  IDLE: "idle",
  CONNECTING: "connecting",
  NOT_CONNECTED: "notConnected",
  COLLECTING: "collecting",
  ACCEPTED: "accepted",
  UNCERTAIN: "uncertain",
  NO_HAND: "noHand",
  FINISHING: "finishing",
  UNAVAILABLE: "unavailable",
};

function validEvent(event) {
  switch (event?.type) {
    case "status": return Object.values(RECOGNITION_STATUS).includes(event.value);
    case "accepted": return typeof event.label === "string" &&
      [event.textUr, event.textEn].every(text => text == null || typeof text === "string") &&
      (event.confidence == null || Number.isFinite(event.confidence));
    case "sentence": return typeof event.text === "string";
    case "error": return true;
    default: return false;
  }
}

/**
 * Checks whether the backend reports a loaded recognition model.
 * Expected backend response: { status: "ok", models: { static: true, dynamic: true } }.
 */
export async function checkRecognitionBackend() {
  if (!API_BASE_URL) return { connected: false, reason: "notConfigured" };
  try {
    const data = await request(ENDPOINTS.health, { timeout: 4000 });
    const ok = data && data.models && (data.models.static || data.models.dynamic);
    return { connected: Boolean(ok), reason: ok ? null : "modelNotLoaded" };
  } catch {
    return { connected: false, reason: "unreachable" };
  }
}

/**
 * Opens a recognition session. In the planned design, frames are sent over a WebSocket
 * (SRS CI 02, proposed) and the server returns events:
 *   { type: "status", value: "collecting" | "uncertain" | "noHand" }
 *   { type: "accepted", label, textUr, textEn, confidence }
 *   { type: "sentence", text, language }
 * The caller receives these through onEvent. No events are invented locally.
 */
export function createRecognitionSession({ mode, language, onEvent, onClose }) {
  if (!SIGNALING_URL) return null;
  let ws;
  try {
    ws = new WebSocket(`${SIGNALING_URL.replace(/\/$/, "")}/recognition?mode=${encodeURIComponent(mode)}&lang=${encodeURIComponent(language)}`);
  } catch {
    return null;
  }
  ws.binaryType = "arraybuffer";
  ws.onmessage = ({ data }) => {
    if (typeof data !== "string" || data.length > MAX_EVENT_BYTES || encoder.encode(data).length > MAX_EVENT_BYTES) return;
    let event;
    try { event = JSON.parse(data); } catch { return; }
    if (validEvent(event)) onEvent?.(event);
  };
  let closed = false;
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(connectTimeout);
    ws.onmessage = ws.onopen = ws.onerror = ws.onclose = null;
    try {
      if (ws.readyState < WebSocket.CLOSING) ws.close();
    } catch { /* handlers have already been detached */ }
  }
  function fail() {
    if (closed) return;
    close();
    onClose?.();
  }
  function send(data) {
    try { ws.send(data); } catch { fail(); }
  }
  function sendControl(event) {
    if (closed || ws.readyState !== WebSocket.OPEN) return;
    const data = JSON.stringify(event);
    // Reserve room beyond the frame queue so a mode change reaches the server under backpressure.
    if (ws.bufferedAmount > MAX_BUFFER_BYTES + CONTROL_BUFFER_BYTES - encoder.encode(data).length) {
      fail();
      return;
    }
    send(data);
  }
  const connectTimeout = setTimeout(fail, 10000);
  ws.onopen = () => clearTimeout(connectTimeout);
  ws.onclose = ws.onerror = fail;
  return {
    get canSendFrame() { return !closed && ws.readyState === WebSocket.OPEN && ws.bufferedAmount <= MAX_BUFFER_BYTES - MAX_FRAME_BYTES; },
    sendFrame(blob) {
      if (!this.canSendFrame || blob.type !== "image/jpeg" || !blob.size || blob.size > MAX_FRAME_BYTES) return;
      send(blob);
    },
    finishPhrase() { sendControl({ type: "finishPhrase" }); },
    setMode(mode) {
      if (mode === "alphabet" || mode === "conversation") sendControl({ type: "mode", value: mode });
    },
    close,
    get open() { return !closed && ws.readyState === WebSocket.OPEN; },
  };
}
