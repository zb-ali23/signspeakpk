// Recognition service: the interface between the camera screen and the future AI backend.
// The trained CNN/LSTM models and landmark extraction run on the server (SDS 3.1, SRS CO 02, CO 03).
// Until the backend reports that a model is loaded, the screen shows "AI Recognition Model Not Connected"
// and NO labels, sentences or confidence values are produced here.
import { API_BASE_URL, SIGNALING_URL, ENDPOINTS } from "../config/api.js";
import { request } from "./http.js";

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
    ws = new WebSocket(`${SIGNALING_URL.replace(/\/$/, "")}/recognition?mode=${encodeURIComponent(mode)}&lang=${language}`);
  } catch {
    return null;
  }
  ws.binaryType = "arraybuffer";
  ws.onmessage = (m) => {
    try { onEvent?.(JSON.parse(m.data)); } catch { /* ignore malformed event */ }
  };
  ws.onclose = () => onClose?.();
  ws.onerror = () => onClose?.();
  return {
    sendFrame(blob) { if (ws.readyState === WebSocket.OPEN) ws.send(blob); },
    finishPhrase() { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "finishPhrase" })); },
    setMode(m) { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "mode", value: m })); },
    close() { try { ws.close(); } catch { /* ignore */ } },
    get open() { return ws.readyState === WebSocket.OPEN; },
  };
}
