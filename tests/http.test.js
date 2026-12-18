import { afterEach, describe, expect, it, vi } from "vitest";
import { request } from "../src/services/http.js";

afterEach(() => vi.unstubAllGlobals());

describe("API response messages", () => {
  it("preserves a JSON error when an endpoint normally returns audio", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(
      { detail: "Speech provider is unavailable." }, { status: 503 }
    )));
    await expect(request("/speech/tts", { raw: true })).rejects.toMatchObject({
      message: "Speech provider is unavailable.",
      status: 503,
    });
  });

  it("uses a translatable fallback when a proxy returns an HTML error page", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<p>Bad Gateway</p>", { status: 502 })));
    await expect(request("/history")).rejects.toMatchObject({
      message: "Request failed.",
      status: 502,
    });
  });
});
