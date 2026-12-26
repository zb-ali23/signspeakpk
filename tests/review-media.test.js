import { afterEach, expect, it, vi } from "vitest";
import { checkReferenceVideos } from "../src/avatar/reviewFiles.js";

function mp4(name, { type = "video/mp4", signature = "ftyp" } = {}) {
  const header = new Uint8Array(16);
  header[3] = 16;
  header.set(new TextEncoder().encode(signature), 4);
  return new File([header], name, { type });
}

function browserMetadata({ duration, width, height, completes = true }) {
  const revoke = vi.fn();
  const video = {
    duration, videoWidth: width, videoHeight: height,
    set src(value) {
      if (completes) queueMicrotask(() => this.onloadedmetadata?.());
    },
    removeAttribute: vi.fn(), load: vi.fn(),
  };
  vi.stubGlobal("document", { createElement: () => video });
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:fixture");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(revoke);
  return { revoke, video };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("validates the MP4 container, type and file size before decoding metadata", async () => {
  const { revoke } = browserMetadata({ duration: 15, width: 1920, height: 1080 });
  const valid = mp4("valid.mp4");
  const large = { name: "large.mp4", type: "video/mp4", size: 129 * 1024 * 1024, slice: vi.fn() };
  const result = await checkReferenceVideos([
    mp4("signature.mp4", { signature: "text" }), mp4("mime.mp4", { type: "text/plain" }), large, valid,
  ]);
  expect(result).toEqual({ accepted: [valid], rejected: ["signature.mp4", "mime.mp4", "large.mp4"] });
  expect(large.slice).not.toHaveBeenCalled();
  expect(revoke).toHaveBeenCalledOnce();
});

it.each([{ duration: 181, width: 1920, height: 1080 }, { duration: 30, width: 4096, height: 3000 }])(
  "releases the probe when decoded duration or dimensions exceed review limits (%j)",
  async (metadata) => {
    const { revoke } = browserMetadata(metadata);
    expect(await checkReferenceVideos([mp4("invalid.mp4")])).toEqual({ accepted: [], rejected: ["invalid.mp4"] });
    expect(revoke).toHaveBeenCalledWith("blob:fixture");
  },
);

it("bounds total reference bytes and the number of metadata probes", async () => {
  const { revoke } = browserMetadata({ duration: 5, width: 640, height: 480 });
  const fullSize = (name) => Object.defineProperty(mp4(name), "size", { value: 128 * 1024 * 1024 });
  const result = await checkReferenceVideos([fullSize("first.mp4"), fullSize("second.mp4"), mp4("extra.mp4")]);
  expect(result.rejected).toEqual(["extra.mp4"]);
  expect(revoke).toHaveBeenCalledTimes(2);
  revoke.mockClear();
  const many = await checkReferenceVideos(Array.from({ length: 13 }, (_, index) => mp4(`${index}.mp4`)));
  expect(many.rejected).toEqual(["12.mp4"]);
  expect(revoke).toHaveBeenCalledTimes(12);
});

it("releases a pending reference probe when selection is canceled", async () => {
  const { revoke, video } = browserMetadata({ completes: false });
  const controller = new AbortController();
  const pending = checkReferenceVideos([mp4("cancel.mp4")], controller.signal);
  await vi.waitFor(() => expect(URL.createObjectURL).toHaveBeenCalledOnce());
  controller.abort();
  await pending;
  expect(video.removeAttribute).toHaveBeenCalledWith("src");
  expect(revoke).toHaveBeenCalledWith("blob:fixture");
});
