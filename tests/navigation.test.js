import { describe, expect, it } from "vitest";
import { configuredEndpoint, googleAuthorizationUrl, googleRegisteredOrigin, safeReturnPath } from "../src/utils/navigation.js";
import { playbackSteps } from "../src/components/PslAvatarViewer.jsx";

describe("untrusted navigation targets", () => {
  it("keeps only canonical app return paths", () => {
    expect(safeReturnPath("/app/history?filter=sign")).toBe("/app/history?filter=sign");
    for (const value of ["//example.org", "/app/%2e%2e/login", "/app\\@example.org", "javascript:alert(1)", "/application"]) {
      expect(safeReturnPath(value)).toBe("/app");
    }
  });

  it("requires secure configured endpoints and keeps same-origin routes", () => {
    expect(configuredEndpoint("/api/", ["https:"])).toBe("/api");
    expect(configuredEndpoint("wss://example.org/signal", ["wss:"])).toBe("wss://example.org/signal");
    for (const value of ["//example.org/api", "http://example.org/api", "https://u:p@example.org", "/api?secret=1"]) {
      expect(configuredEndpoint(value, ["https:"])).toBe("");
    }
  });

  it("requires the Google authorization path and one registered redirect URI", () => {
    const origin = "http://localhost:5173";
    const callback = encodeURIComponent(origin + "/api/auth/google/callback");
    const legitimate = "https://accounts.google.com/o/oauth2/v2/auth?state=fixture&redirect_uri=" + callback;
    expect(googleRegisteredOrigin(origin)).toBe(origin);
    expect(googleRegisteredOrigin("http://example.org")).toBe("");
    expect(googleAuthorizationUrl(legitimate, origin)).toBe(legitimate);
    expect(googleAuthorizationUrl(legitimate, "https://test.example.org")).toBe("");
    expect(googleAuthorizationUrl(legitimate.replace("accounts.google.com", "accounts.google.com.example.org"), origin)).toBe("");
    expect(googleAuthorizationUrl(legitimate + "&redirect_uri=" + callback, origin)).toBe("");
  });

  it("keeps AI text as text and restricts animation URLs to local clips", () => {
    const text = "<b>fixture</b>";
    const items = [
      { text, clipUrl: "https://example.org/clip.json" },
      { kind: "fingerspell", letters: [null, { letter: "A", clipUrl: "/avatar/clips/letter-a.json" }] },
      { text, clipUrl: "/avatar/clips/../remote.json" },
      { text, clipUrl: "blob:fixture" },
    ];
    expect(playbackSteps(items)).toEqual([
      { text, clipUrl: undefined }, { text: "A", clipUrl: "/avatar/clips/letter-a.json" },
      { text, clipUrl: undefined }, { text, clipUrl: undefined },
    ]);
    expect(playbackSteps(items, ["blob:fixture"]).at(-1).clipUrl).toBe("blob:fixture");
  });
});
