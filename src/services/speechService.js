// Speech features.
// 1) Browser Web Speech API: used only where the browser supports it. In some browsers (for example Chrome)
//    speech recognition audio is processed by the browser vendor's online service, so the app shows the
//    external processing notice first (SRS FR 47, BR 14).
// 2) Backend speech provider: placeholders for the provider to be selected (SRS SI 1, OI 04).
import { ENDPOINTS } from "../config/api.js";
import { request } from "./http.js";

export const LANG_CODES = { en: "en-US", ur: "ur-PK" };

export function speechRecognitionSupported() {
  return typeof window !== "undefined" && Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}
export function speechSynthesisSupported() {
  return typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
}

export function getVoices() {
  if (!speechSynthesisSupported()) return [];
  return window.speechSynthesis.getVoices();
}
export function voicesForLanguage(lang) {
  const prefix = lang === "ur" ? "ur" : "en";
  return getVoices().filter((voice) => voice.lang?.toLowerCase().split("-")[0] === prefix);
}

export function localVoicesForLanguage(lang) {
  return voicesForLanguage(lang).filter((voice) => voice.localService === true);
}

/** Speaks text with the browser voice for the language. Resolves false if no voice exists for it. */
export function speakWithBrowser(text, lang, { rate = 1, voiceURI, signal, onStart } = {}) {
  return new Promise((resolve) => {
    if (!text || signal?.aborted) return resolve(false);
    const voices = localVoicesForLanguage(lang);
    if (!voices.length) return resolve(false);
    const synth = window.speechSynthesis;
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = voices.find((voice) => voice.voiceURI === voiceURI) || voices[0];
    utterance.lang = utterance.voice.lang;
    utterance.rate = rate;
    function finish(played) {
      clearTimeout(startTimer);
      signal?.removeEventListener("abort", cancel);
      utterance.onstart = utterance.onend = utterance.onerror = null;
      resolve(played);
    }
    function cancel() {
      finish(false);
      synth.cancel();
    }
    const startTimer = setTimeout(cancel, 5000);
    signal?.addEventListener("abort", cancel, { once: true });
    utterance.onstart = () => { clearTimeout(startTimer); onStart?.(); };
    utterance.onend = () => finish(true);
    utterance.onerror = () => finish(false);
    try {
      synth.cancel();
      synth.speak(utterance);
    } catch {
      finish(false);
    }
  });
}
export function stopSpeaking() {
  if (speechSynthesisSupported()) window.speechSynthesis.cancel();
}

/** Backend STT for one completed utterance (SRS FR 20). */
export async function backendStt(audioBlob, language) {
  const form = new FormData();
  form.append("audio", audioBlob);
  form.append("language", language);
  return request(ENDPOINTS.speechStt, { method: "POST", body: form, timeout: 30000 });
}
