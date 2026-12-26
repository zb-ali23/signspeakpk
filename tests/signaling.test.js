import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SignalingClient } from "../src/services/signalingService.js";

vi.mock("../src/config/api.js", () => ({ SIGNALING_URL: "wss://signal.example.test" }));

let sockets;
let client;

class SocketFixture {
  static OPEN = 1;
  readyState = 0;
  bufferedAmount = 0;
  send = vi.fn();
  close = vi.fn();

  constructor(url) { sockets.push(this); this.url = url; }
  open() { this.readyState = SocketFixture.OPEN; this.onopen(); }
  receive(message) { this.onmessage({ data: JSON.stringify(message) }); }
  register() { this.receive({ type: "registered", userId: "fixture-user" }); }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", SocketFixture);
  sockets = [];
  client = new SignalingClient();
  client.connect();
});

afterEach(() => {
  client.disconnect();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("waits for valid registration and dispatches only known, valid call messages", () => {
  const [socket] = sockets;
  const incoming = vi.fn();
  const ice = vi.fn();
  client.on("incoming", incoming);
  client.on("ice", ice);
  const invite = { type: "incoming", callId: "fixture-call", fromName: "Fixture caller" };

  socket.open();
  expect(socket.url).toBe("wss://signal.example.test/call");
  expect(socket.send).toHaveBeenCalledWith('{"type":"register"}');
  socket.receive(invite);
  socket.receive({ type: "registered" });
  socket.receive({ type: "state", state: "connected" });
  expect(client.state).toBe("connecting");
  expect(client.send({ type: "call", requestId: "fixture-request" })).toBe(false);
  expect(incoming).not.toHaveBeenCalled();

  socket.register();
  socket.receive(invite);
  socket.receive({ type: "ice", callId: "fixture-call", candidate: {} });
  expect(client.state).toBe("connected");
  expect(incoming).toHaveBeenCalledExactlyOnceWith(invite);
  expect(ice).not.toHaveBeenCalled();
});

it("closes an unregistered socket and ignores its queued events after reconnecting", () => {
  const [first] = sockets;
  first.open();
  const lateClose = first.onclose;
  const lateMessage = first.onmessage;
  vi.advanceTimersByTime(10000);
  expect(first.close).toHaveBeenCalledOnce();
  expect(client.state).toBe("failed");

  client.connect();
  const next = sockets[1];
  next.open();
  lateMessage({ data: '{"type":"registered","userId":"stale"}' });
  expect(client.state).toBe("connecting");
  next.register();
  lateClose();
  expect(client.state).toBe("connected");
});

it("bounds UTF-8 frame size and releases the socket on inbound overload", () => {
  const [socket] = sockets;
  socket.open();
  socket.register();
  const large = "ش".repeat(70 * 1024);
  expect(client.send({ type: "caption", text: large })).toBe(false);
  socket.receive({ type: "caption", callId: "fixture-call", text: large });
  expect(client.state).toBe("failed");
  expect(socket.close).toHaveBeenCalledOnce();
});

it("limits inbound bursts and queued outbound messages", () => {
  const [socket] = sockets;
  socket.open();
  socket.register();
  const hangup = { type: "hangup", callId: "fixture-call" };
  expect(client.send(hangup)).toBe(true);
  socket.bufferedAmount = 512 * 1024;
  expect(client.send(hangup)).toBe(false);
  for (let index = 0; index < 512; index++) socket.receive(hangup);
  expect(client.state).toBe("failed");
  expect(socket.close).toHaveBeenCalledOnce();
});
