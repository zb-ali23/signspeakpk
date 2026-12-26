// Browser speech recognition (Web Speech API) for one utterance at a time (SRS FR 20).
import { useCallback, useEffect, useRef, useState } from "react";
import { LANG_CODES, speechRecognitionSupported } from "../services/speechService.js";

export function useSpeechRecognition() {
  const recRef = useRef(null);
  const [phase, setPhase] = useState("idle");
  const [soundActive, setSoundActive] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [interim, setInterim] = useState("");
  const [error, setError] = useState(null);
  const supported = speechRecognitionSupported();

  const abort = useCallback(() => {
    const rec = recRef.current;
    recRef.current = null;
    try { rec?.abort(); } catch { /* ignore */ }
  }, []);

  const cancel = useCallback(() => {
    abort();
    setPhase("idle");
    setSoundActive(false);
    setInterim("");
  }, [abort]);

  const stop = useCallback(() => {
    const rec = recRef.current;
    if (!rec) return;
    try {
      rec.stop();
      if (recRef.current === rec) {
        setPhase("processing");
        setSoundActive(false);
      }
    } catch { cancel(); }
  }, [cancel]);

  const start = useCallback((lang = "en") => {
    if (recRef.current) return;
    if (!supported) { setError("notSupported"); return; }
    setError(null);
    setInterim("");
    setSoundActive(false);
    const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new Rec();
    rec.lang = LANG_CODES[lang] || "en-US";
    rec.interimResults = true;
    rec.continuous = false; // one completed utterance
    rec.maxAlternatives = 1;
    rec.onsoundstart = () => { if (recRef.current === rec) setSoundActive(true); };
    rec.onsoundend = () => { if (recRef.current === rec) setSoundActive(false); };
    rec.onaudioend = () => {
      if (recRef.current !== rec) return;
      setSoundActive(false);
      setPhase("processing");
    };
    rec.onresult = (e) => {
      if (recRef.current !== rec) return;
      let final = "", inter = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) final += r[0].transcript; else inter += r[0].transcript;
      }
      if (final) setTranscript((t) => (t ? t + " " : "") + final.trim());
      setInterim(inter);
    };
    rec.onerror = (e) => {
      if (recRef.current !== rec) return;
      const map = { "not-allowed": "permissionDenied", "service-not-allowed": "permissionDenied", "no-speech": "noSpeech", "audio-capture": "deviceNotFound", "network": "network", "language-not-supported": "languageNotSupported" };
      setError(map[e.error] || "unknown");
      cancel();
    };
    rec.onend = () => {
      if (recRef.current !== rec) return;
      recRef.current = null;
      setPhase("idle");
      setSoundActive(false);
      setInterim("");
    };
    recRef.current = rec;
    try {
      rec.start();
      if (recRef.current === rec) setPhase("listening");
    } catch {
      cancel();
      setError("unknown");
    }
  }, [supported, cancel]);

  useEffect(() => {
    window.addEventListener("pagehide", cancel);
    return () => {
      window.removeEventListener("pagehide", cancel);
      abort();
    };
  }, [abort, cancel]);

  return { supported, phase, soundActive, transcript, setTranscript, interim, error, start, stop, cancel };
}

export const SPEECH_ERROR_TEXT = {
  notSupported: "Speech recognition is not supported in this browser. You can type your message instead.",
  permissionDenied: "Microphone permission was denied. Allow microphone access in the browser's site settings, or type instead.",
  noSpeech: "No speech was heard. Please try again or type your message.",
  deviceNotFound: "No microphone was found. Connect a microphone or type your message.",
  network: "The browser's speech service could not be reached. Check your connection or type your message.",
  languageNotSupported: "This browser cannot recognize speech in the selected language. Try English, or type your message.",
  unknown: "Speech could not be recognized. Please try again or type your message.",
};
