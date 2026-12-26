import { afterEach, expect, it, vi } from "vitest";
import { createRecognitionSession } from "../src/services/recognitionService.js";

vi.mock("../src/config/api.js", () => ({ API_BASE_URL: "/api", SIGNALING_URL: "/signal", ENDPOINTS: {} }));

afterEach(() => vi.unstubAllGlobals());

function mockSocket() {
  let socket;
  vi.stubGlobal("WebSocket", class {
    static OPEN = 1;
    static CLOSING = 2;
    constructor() {
      this.readyState = 1;
      this.bufferedAmount = 0;
      this.send = vi.fn();
      this.close = vi.fn();
      socket = this;
    }
  });
  return () => socket;
}

it("keeps frame buffering bounded and disables callbacks when recognition stops", () => {
  const getSocket = mockSocket();
  const onClose = vi.fn();
  const onEvent = vi.fn();
  const session = createRecognitionSession({ mode: "conversation", language: "ur", onClose, onEvent });
  const socket = getSocket();
  try {
    const frame = new Blob([new Uint8Array(4096)], { type: "image/jpeg" });
    session.sendFrame(frame);
    expect(socket.send).toHaveBeenCalledWith(frame);
    session.sendFrame(new Blob([new Uint8Array(512 * 1024 + 1)], { type: "image/jpeg" }));
    session.sendFrame(new Blob(["invalid"], { type: "text/plain" }));
    socket.bufferedAmount = 1024 * 1024;
    expect(session.canSendFrame).toBe(false);
    session.sendFrame(frame);
    expect(socket.send).toHaveBeenCalledOnce();
    const sendEvent = event => socket.onmessage({ data: JSON.stringify(event) });
    sendEvent({ type: "accepted", label: { name: "invalid" } });
    sendEvent({ type: "sentence", text: "ش".repeat(17 * 1024) });
    sendEvent({ type: "status", value: "invalid" });
    const accepted = { type: "accepted", label: "FIXTURE", textUr: "مثال", confidence: 0.9 };
    sendEvent(accepted);
    expect(onEvent).toHaveBeenCalledExactlyOnceWith(accepted);
  } finally {
    session.close();
  }
  expect(socket.close).toHaveBeenCalledOnce();
  expect(socket.onclose).toBeNull();
  expect(socket.onmessage).toBeNull();
  expect(onClose).not.toHaveBeenCalled();
});

it("closes a failed recognition send once and disables subsequent sends", () => {
  const getSocket = mockSocket();
  const onClose = vi.fn();
  const session = createRecognitionSession({ mode: "conversation", language: "ur", onClose });
  const socket = getSocket();
  try {
    const previousOnError = socket.onerror;
    session.setMode("unknown");
    session.setMode("alphabet");
    expect(socket.send).toHaveBeenCalledExactlyOnceWith('{"type":"mode","value":"alphabet"}');
    socket.send.mockImplementationOnce(() => { throw new Error(); });
    session.finishPhrase();
    previousOnError();
    session.finishPhrase();
    expect(socket.send).toHaveBeenCalledTimes(2);
    expect(onClose).toHaveBeenCalledOnce();
    expect(socket.close).toHaveBeenCalledOnce();
    expect(session.open).toBe(false);
  } finally {
    session.close();
  }
});

it("reserves room for mode updates and closes when the control queue is full", () => {
  const getSocket = mockSocket();
  const onClose = vi.fn();
  const session = createRecognitionSession({ mode: "conversation", language: "ur", onClose });
  const socket = getSocket();
  try {
    socket.bufferedAmount = 1024 * 1024;
    expect(session.canSendFrame).toBe(false);
    session.setMode("alphabet");
    expect(socket.send).toHaveBeenCalledExactlyOnceWith('{"type":"mode","value":"alphabet"}');
    socket.bufferedAmount += 128;
    session.finishPhrase();
    expect(socket.send).toHaveBeenCalledOnce();
    expect(socket.close).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  } finally {
    session.close();
  }
});
