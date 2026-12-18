import { afterEach, expect, it, vi } from "vitest";
import { localVoicesForLanguage, speakWithBrowser } from "../src/services/speechService.js";

const remote = { lang: "en-US", localService: false, voiceURI: "remote" };
const local = { lang: "en-GB", localService: true, voiceURI: "local" };

function install(voices) {
  const synth = { getVoices: () => voices, speak: vi.fn(), cancel: vi.fn() };
  vi.stubGlobal("window", { speechSynthesis: synth, SpeechSynthesisUtterance: class {} });
  vi.stubGlobal("SpeechSynthesisUtterance", class {
    constructor(text) { this.text = text; }
  });
  return synth;
}

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

it("plays the exact selected English text only with a local English voice", async () => {
  const synth = install([remote, local, { ...local, lang: "ur-PK" }, { ...local, lang: "eng" }]);
  expect(localVoicesForLanguage("en")).toEqual([local]);
  const result = speakWithBrowser("I do not want water.", "en", { voiceURI: remote.voiceURI });
  const utterance = synth.speak.mock.calls[0][0];
  expect(utterance).toMatchObject({ text: "I do not want water.", voice: local, lang: "en-GB" });
  utterance.onend();
  await expect(result).resolves.toBe(true);
});

it("does not start browser speech if only a remote voice is available", async () => {
  const synth = install([remote]);
  await expect(speakWithBrowser("Hello.", "en")).resolves.toBe(false);
  expect(synth.speak).not.toHaveBeenCalled();
});

it("cancels a browser speech request when its source changes", async () => {
  const synth = install([local]);
  const controller = new AbortController();
  const result = speakWithBrowser("Hello.", "en", { signal: controller.signal });
  controller.abort();
  await expect(result).resolves.toBe(false);
  expect(synth.cancel).toHaveBeenCalledTimes(2);
});

it("returns an error if a browser voice never starts", async () => {
  vi.useFakeTimers();
  const synth = install([local]);
  const result = speakWithBrowser("Hello.", "en", { signal: new AbortController().signal });
  vi.advanceTimersByTime(5000);
  await expect(result).resolves.toBe(false);
  expect(synth.cancel).toHaveBeenCalledTimes(2);
});
