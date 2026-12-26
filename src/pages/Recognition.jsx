import { Link } from "react-router-dom";
// Live PSL recognition screen (SRS FR 05 to FR 18, FR 48, UI 05).
// The webcam preview is real. Recognition results come only from the backend; when no model is
// connected the screen says so and produces no labels, sentences or confidence values.
import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, CameraOff, Play, Square, Check, ShieldCheck, FlaskConical, List, SlidersHorizontal, ChevronDown, Languages } from "lucide-react";
import CameraPreview from "../components/CameraPreview.jsx";
import TranslationOutput, { LatestSign } from "../components/TranslationOutput.jsx";
import LanguageSelector from "../components/LanguageSelector.jsx";
import { Segmented } from "../components/FormControls.jsx";
import { Alert } from "../components/Feedback.jsx";
import { StateBadge } from "../components/StatusBadge.jsx";
import { useCamera } from "../hooks/useCamera.js";
import { useMediaDevices } from "../hooks/useMediaDevices.js";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { useToast } from "../contexts/ToastContext.jsx";
import { RECOGNITION_STATUS as S, checkRecognitionBackend, createRecognitionSession } from "../services/recognitionService.js";
import { useCloudConsent } from "../hooks/useCloudConsent.jsx";
import { simulationAvailable, openWorkflow, updateWorkflow, finalizeWorkflow, synthesizeWorkflow } from "../services/sequenceService.js";
import { localVoicesForLanguage, speakWithBrowser } from "../services/speechService.js";
import "../styles/recognition.css";

const TONE = { idle: "gray", connecting: "blue", notConnected: "amber", collecting: "blue", accepted: "green", uncertain: "amber", noHand: "amber", finishing: "blue", unavailable: "red" };
const FRAME_INTERVAL_MS = 160; // about 6 frames per second; the final sampling rate is set during validation (SRS OI 02)

export default function Recognition() {
  const { settings, sentenceConsentService, speechProvider, update, t } = useSettings();
  const { notify } = useToast();
  const { cameras, refresh } = useMediaDevices();
  const cam = useCamera({ deviceId: settings.cameraId });
  const stopCapture = cam.stop;
  const [mode, setMode] = useState("conversation");
  const [status, setStatus] = useState(S.IDLE);
  const [running, setRunning] = useState(false);
  const [backendInfo, setBackendInfo] = useState(null);
  const [latest, setLatest] = useState(null);
  const [sequence, setSequence] = useState([]);
  const [sentence, setSentence] = useState("");
  const [log, setLog] = useState([]);
  const [simulation, setSimulation] = useState(false);
  const [workflow, setWorkflow] = useState(null);
  const [busy, setBusy] = useState(false);
  const [audio, setAudio] = useState(null);
  const [audioStatus, setAudioStatus] = useState("");
  const [speechPending, setSpeechPending] = useState(false);
  const [hasEnglishVoice, setHasEnglishVoice] = useState(() => localVoicesForLanguage("en").length > 0);
  const [browserSpeaking, setBrowserSpeaking] = useState(false);
  const [audioSource, setAudioSource] = useState("sequence");
  const [result, setResult] = useState("");
  const [sentenceLanguage, setSentenceLanguage] = useState("");
  const editLock = useRef(false);
  const audioVersion = useRef(0);
  const audioRequest = useRef(false);
  const audioPlayer = useRef(null);
  const browserRequest = useRef(null);
  const sentenceConsent = useCloudConsent(sentenceConsentService);
  const speechConsent = useCloudConsent("speech");
  const frameConsent = useCloudConsent(null, { once: true });
  const [devLabel, setDevLabel] = useState("");
  const sessionRef = useRef(null);
  const timerRef = useRef(null);
  const streamVersion = useRef(0);
  const lang = settings.outputLanguage;

  const stopRecognition = useCallback(() => {
    streamVersion.current++;
    clearInterval(timerRef.current);
    timerRef.current = null;
    const session = sessionRef.current;
    sessionRef.current = null;
    session?.close();
    setRunning(false);
    setStatus((s) => (s === S.NOT_CONNECTED ? s : S.IDLE));
  }, []);

  const failRecognition = useCallback(() => {
    stopRecognition();
    stopCapture();
    setStatus(S.UNAVAILABLE);
  }, [stopRecognition, stopCapture]);

  useEffect(() => {
    window.addEventListener("pagehide", stopRecognition);
    return () => {
      window.removeEventListener("pagehide", stopRecognition);
      stopRecognition();
    };
  }, [stopRecognition]);
  useEffect(() => {
    if (cam.state === "error" && sessionRef.current) {
      stopRecognition();
      setStatus(S.UNAVAILABLE);
    }
  }, [cam.state, stopRecognition]);
  useEffect(() => {
    let active = true;
    simulationAvailable().then((enabled) => { if (active) setSimulation(enabled); }).catch(() => {});
    return () => { active = false; audioVersion.current++; };
  }, []);
  useEffect(() => () => { if (audio) URL.revokeObjectURL(audio); }, [audio]);
  useEffect(() => {
    const refreshVoices = () => setHasEnglishVoice(localVoicesForLanguage("en").length > 0);
    const synth = window.speechSynthesis;
    refreshVoices();
    synth?.addEventListener("voiceschanged", refreshVoices);
    return () => synth?.removeEventListener("voiceschanged", refreshVoices);
  }, []);
  useEffect(() => {
    audioVersion.current++;
    setAudio(null);
    setAudioStatus("");
    return () => browserRequest.current?.abort();
  }, [lang, workflow?.id, workflow?.revision, audioSource, settings.speechEnabled,
    settings.speechRate, settings.speechVoice, speechProvider]);
  useEffect(() => {
    if (speechProvider === "azure" && speechConsent.consent !== true) {
      audioVersion.current++;
      setAudio(null);
      setAudioStatus("");
    }
  }, [speechConsent.consent, speechProvider]);

  const addAccepted = useCallback((item) => {
    setLatest(item);
    setSequence((seq) => [...seq, item]);
    setLog((l) => [{ ...item, at: new Date() }, ...l].slice(0, 40));
  }, []);

  const handleEvent = useCallback((ev) => {
    if (ev.type === "status" && Object.values(S).includes(ev.value)) setStatus(ev.value);
    if (ev.type === "accepted") { setStatus(S.ACCEPTED); addAccepted({ label: ev.label, textEn: ev.textEn, textUr: ev.textUr, confidence: typeof ev.confidence === "number" ? ev.confidence : undefined }); }
    if (ev.type === "sentence") {
      setSentence(ev.text || "");
      setSentenceLanguage(lang);
      setStatus(S.COLLECTING);
    }
    if (ev.type === "error") { failRecognition(); notify(t("The recognition service reported an error."), "error"); }
  }, [addAccepted, failRecognition, notify, t, lang]);

  const startCamera = async () => { await cam.start(); refresh(); };
  const stopCamera = () => { stopRecognition(); stopCapture(); };

  const startRecognition = async () => {
    const version = ++streamVersion.current;
    setStatus(S.CONNECTING);
    const info = await checkRecognitionBackend();
    if (version !== streamVersion.current) return;
    setBackendInfo(info);
    if (!info.connected) { setStatus(S.NOT_CONNECTED); return; }
    const allowed = await frameConsent.requestConsent(t("recognitionFrameNotice"));
    if (version !== streamVersion.current) return;
    if (!allowed) { setStatus(S.IDLE); return; }
    if (!cam.stream.current) {
      const stream = await cam.start();
      if (version !== streamVersion.current) return;
      if (!stream) { setStatus(S.IDLE); return; }
      refresh();
    }
    const session = createRecognitionSession({ mode, language: lang, onEvent: handleEvent,
      onClose: () => { if (sessionRef.current === session) failRecognition(); } });
    if (!session) {
      stopCapture();
      setStatus(S.NOT_CONNECTED);
      setBackendInfo({ connected: false, reason: "noStream" });
      return;
    }
    sessionRef.current = session;
    setRunning(true);
    setStatus(S.COLLECTING);
    let encoding = false;
    timerRef.current = setInterval(async () => {
      if (encoding || !session.canSendFrame) return;
      encoding = true;
      try {
        const frame = await cam.captureFrame();
        if (frame && sessionRef.current === session) session.sendFrame(frame);
      } catch {
        if (sessionRef.current === session) failRecognition();
      } finally {
        encoding = false;
      }
    }, FRAME_INTERVAL_MS);
  };

  const changeMode = (m) => {
    setMode(m);
    sessionRef.current?.setMode(m); // the server clears its temporal context; accepted text is kept (SRS FR 06)
  };

  async function runSequence(task) {
    if (editLock.current) return;
    editLock.current = true;
    setBusy(true);
    try { await task(); }
    catch (err) {
      if (err.status === 409 || err.status === 404) setResult("sequenceConflict");
      else notify(t(err.message), "error");
    } finally {
      editLock.current = false;
      setBusy(false);
    }
  }

  const finishPhrase = () => runSequence(async () => {
    if (!sequence.length) return;
    if (sessionRef.current?.open) {
      sessionRef.current.finishPhrase();
      return;
    }
    if (!workflow) return;
    if (workflow.result?.language && workflow.result.language !== lang) {
      setResult("finalizedLanguage");
      return;
    }
    if (!sentenceConsentService) return;
    await sentenceConsent.requestConsent(t(sentenceConsentService === "sentenceGroq" ? "sentenceGroqNotice" : "sentenceNotice"));
    setStatus(S.FINISHING);
    try {
      const response = await finalizeWorkflow(workflow, lang);
      setWorkflow({ ...workflow, result: response });
      setSentence(response.text);
      setSentenceLanguage(lang);
      setResult(`sentence_${response.status}`);
    } finally {
      setStatus(running ? S.COLLECTING : S.IDLE);
    }
  });

  async function speak() {
    if (audioRequest.current) return;
    if (!workflow || !settings.speechEnabled) {
      notify(t("speechDisabled"), "warning");
      return;
    }
    if (!speechProvider) {
      setAudioStatus("Speech provider is unavailable.");
      return;
    }
    browserRequest.current?.abort();
    audioRequest.current = true;
    const version = ++audioVersion.current;
    try {
      if (speechProvider === "azure" && !await speechConsent.requestConsent(t("speechNotice"))) {
        if (version === audioVersion.current) setAudioStatus("speechConsentNeeded");
        return;
      }
      if (version !== audioVersion.current) return;
      setAudio(null);
      setSpeechPending(true);
      setAudioStatus("preparingAudio");
      const blob = await synthesizeWorkflow(workflow, lang, audioSource);
      if (version === audioVersion.current) {
        setAudio(URL.createObjectURL(blob));
        setAudioStatus("audioReady");
      }
    } catch (err) {
      if (version === audioVersion.current) setAudioStatus(err.message);
    } finally {
      audioRequest.current = false;
      setSpeechPending(false);
    }
  }

  const shownSentence = sentenceLanguage === lang ? sentence : "";
  const browserSpeechText = audioSource === "sentence" ? shownSentence :
    workflow?.events.map((event) => event.textEn || event.label).join(" ");

  async function speakEnglishInBrowser() {
    if (browserRequest.current) {
      browserRequest.current.abort();
      return;
    }
    const controller = new AbortController();
    browserRequest.current = controller;
    const version = audioVersion.current;
    audioPlayer.current?.pause();
    setBrowserSpeaking(true);
    setAudioStatus("preparingAudio");
    try {
      const played = await speakWithBrowser(browserSpeechText, "en", {
        rate: settings.speechRate, voiceURI: settings.voiceURI, signal: controller.signal,
        onStart: () => setAudioStatus("browserSpeechPlaying"),
      });
      if (version === audioVersion.current && !audioRequest.current) {
        setAudioStatus(controller.signal.aborted || played ? "" : "browserSpeechFailed");
      }
    } finally {
      browserRequest.current = null;
      setBrowserSpeaking(false);
    }
  }

  const copy = async () => {
    const text = shownSentence || sequence.map((s) => (lang === "ur" ? s.textUr : s.textEn) || s.label).join(" ");
    try { await navigator.clipboard.writeText(text); notify(t("copied"), "success", 2000); }
    catch { notify(t("Copy is not allowed in this browser."), "error"); }
  };

  function applyWorkflow(next) {
    setWorkflow(next);
    setSequence(next.events);
    const last = next.events.at(-1);
    setLatest(last || null);
    setSentence("");
    setResult("");
    setAudioSource("sequence");
  }

  const editSequence = (action) => runSequence(async () => {
    if (!workflow) {
      const events = action === "undo" ? sequence.slice(0, -1) : [];
      setSequence(events);
      setLatest(events.at(-1) || null);
      setSentence("");
      return;
    }
    applyWorkflow(await updateWorkflow(workflow, action));
  });

  const addDevLabel = (event) => {
    event.preventDefault();
    if (!devLabel.trim()) return;
    runSequence(async () => {
      const current = workflow || await openWorkflow();
      if (!workflow) setWorkflow(current);
      const next = await updateWorkflow(current, "events", { label: devLabel.trim(), segmentId: crypto.randomUUID() });
      applyWorkflow(next);
      setLog((current) => [{ ...next.events.at(-1), at: new Date(), dev: true }, ...current].slice(0, 40));
      setDevLabel("");
    });
  };

  const startNewSequence = () => runSequence(async () => {
    const next = await openWorkflow();
    applyWorkflow(next);
    setLog([]);
  });

  const notConnected = status === S.NOT_CONNECTED;

  return (
    <div className="recognition-page">
      {sentenceConsent.consentDialog}
      {speechConsent.consentDialog}
      {frameConsent.consentDialog}
      <div className="recognition-heading">
        <h1>{t("Sign to text")}</h1>
        <p>{t("Keep your hands in frame and sign at a steady pace.")}</p>
      </div>

      <div className="recognition-panels">
          <div className="card recognition-card recognition-camera">
            <div className="row-between recognition-mode">
              <div className="row">
                <span className="label">{t("recognitionMode")}</span>
                <Segmented value={mode} onChange={changeMode} label={t("recognitionMode")} options={[{ value: "alphabet", label: t("modeAlphabet") }, { value: "conversation", label: t("modeConversation") }]} />
              </div>
              <span role="status"><StateBadge tone={TONE[status]}>{t(`st_${status}`)}</StateBadge></span>
            </div>
            <CameraPreview ref={cam.videoRef} state={cam.state} error={cam.error}
              overlayTop={cam.state === "on" && <>
                <span className="pill-dark">{running ? <><span className="live-dot" /> {t("Live")}</> : t("Preview")}</span>
                <span className="pill-dark">{mode === "alphabet" ? t("modeAlphabet") : t("modeConversation")}</span>
              </>} />
            <LatestSign latest={latest} emptyText={notConnected ? t("modelNotConnected") : null} />
            <div className="recognition-camera-buttons">
                {cam.state !== "on" && cam.state !== "starting" ? (
                  <button className="btn btn-primary" onClick={startCamera} disabled={status === S.CONNECTING}><Camera size={18} aria-hidden="true" />{t("startCamera")}</button>
                ) : (
                  <button className="btn btn-secondary" onClick={stopCamera}><CameraOff size={18} aria-hidden="true" />{t("stopCamera")}</button>
                )}
                {!running ? (
                  <button className={cam.state === "on" ? "btn btn-primary" : "btn btn-secondary"} onClick={startRecognition} disabled={status === S.CONNECTING}><Play size={18} aria-hidden="true" />{t("startRecognition")}</button>
                ) : (
                  <button className="btn btn-danger" onClick={stopRecognition}><Square size={16} aria-hidden="true" />{t("stopRecognition")}</button>
                )}
                <button className="btn btn-navy" onClick={finishPhrase} disabled={!sequence.length || busy || !sentenceConsentService}><Check size={18} aria-hidden="true" />{t("finishPhrase")}</button>
            </div>
            <details className="camera-options">
              <summary><SlidersHorizontal size={17} aria-hidden="true" />{t("Camera options")}<ChevronDown className="recognition-chevron" size={17} aria-hidden="true" /></summary>
              <label className="row" style={{ gap: 8 }}>
                <span className="label">{t("camera")}</span>
                <select className="select" value={settings.cameraId} onChange={(e) => { update({ cameraId: e.target.value }); if (cam.state === "on") cam.start(e.target.value); }}>
                  <option value="">{t("defaultCamera")}</option>
                  {cameras.map((c, i) => <option key={c.deviceId || i} value={c.deviceId}>{c.label || `${t("camera")} ${new Intl.NumberFormat(settings.uiLanguage).format(i + 1)}`}</option>)}
                </select>
              </label>
              <p className="muted row type-description" style={{ gap: 8, marginTop: 8, marginBottom: 0 }}><ShieldCheck size={16} color="var(--green)" />{t("privacyNotice")}</p>
            </details>
          </div>

        <div className="recognition-translation-column">
          <div className="card recognition-card">
            <div className="recognition-translation-head">
              <h2><Languages size={21} aria-hidden="true" />{t("Translation")}</h2>
              <div className="row-between">
                <span>{t("Output language")}</span>
                <LanguageSelector compact value={lang} label={t("Output language")} onChange={(v) => update({ outputLanguage: v })} />
              </div>
            </div>
            <TranslationOutput sequence={sequence} sentence={shownSentence} outputLanguage={lang} onSpeak={speak} onCopy={copy} onClear={() => editSequence("clear")} onRemoveLast={() => editSequence("undo")} busy={busy} speechPending={speechPending} />
            {workflow && <div className="stack" style={{ marginTop: 12 }}>
              <label>{t("speechSource")}
                <select className="select" value={audioSource} onChange={(e) => setAudioSource(e.target.value)}>
                  <option value="sequence">{t("signSequence")}</option>
                  <option value="sentence" disabled={!shownSentence}>{t("generatedSentence")}</option>
                </select>
              </label>
              {lang === "en" && hasEnglishVoice && settings.speechEnabled && browserSpeechText &&
                <button type="button" className="btn btn-secondary btn-sm" disabled={speechPending}
                  onClick={speakEnglishInBrowser}>
                  {t(browserSpeaking ? "stopBrowserSpeech" : "speakInBrowser")}
                </button>}
              {audio && <>
                <audio ref={audioPlayer} src={audio} controls preload="metadata" aria-label={t("speechPlayer")}
                  onError={() => setAudioStatus("Audio could not be played.")} />
                <div className="row">
                  <button className="btn btn-secondary btn-sm" onClick={() => {
                    browserRequest.current?.abort();
                    audioPlayer.current.currentTime = 0;
                    audioPlayer.current.play().catch(() => notify(t("Audio could not be played."), "warning"));
                  }}>{t("replay")}</button>
                  <button className="btn btn-secondary btn-sm" onClick={() => {
                    audioPlayer.current.pause();
                    audioPlayer.current.currentTime = 0;
                  }}>{t("stop")}</button>
                </div>
              </>}
              <div role="status">{audioStatus ? t(audioStatus) : speechPending ? t("preparingAudio") : ""}</div>
              {result && <p role="status">{t(result)}</p>}
              {["finalizedLanguage", "sequenceConflict"].includes(result) &&
                <button className="btn btn-secondary btn-sm" onClick={startNewSequence} disabled={busy}>{t("newSequence")}</button>}
            </div>}
          </div>
          <details className="card recognition-card session-log">
            <summary><List size={19} aria-hidden="true" />{t("sessionLog")}<ChevronDown className="recognition-chevron" size={17} aria-hidden="true" /></summary>
            <small className="muted">{settings.saveHistory ? t("historyEnabled") : t("historyDisabled")}</small>
            {workflow && <Link className="btn btn-ghost btn-sm" to={`/app/feedback?session=${workflow.id}`}>{t("feedback")}</Link>}
            {log.length ? (
              <ul className="status-list">
                {log.map((l, i) => <li key={i}><span>{l.label}{l.dev && <span className="badge badge-amber" style={{ marginInlineStart: 6 }}>DEV</span>}</span><small className="muted">{l.at.toLocaleTimeString(settings.uiLanguage)}</small></li>)}
              </ul>
            ) : <p className="muted" style={{ margin: 0 }}>{t("emptySession")}</p>}
          </details>
        </div>
      </div>
    {notConnected && (
      <Alert type="warning" title={t("modelNotConnected")}>
        {backendInfo?.reason === "notConfigured" && t("Live recognition is unavailable on this installation.")}
        {backendInfo?.reason === "unreachable" && t("The recognition server could not be reached.")}
        {backendInfo?.reason === "modelNotLoaded" && t("A recognition model is not ready.")}
        {backendInfo?.reason === "noStream" && t("Live recognition is unavailable on this installation.")}
        {" "}{t("The camera preview still works so you can check lighting and framing.")}
      </Alert>
    )}

    {import.meta.env.DEV && simulation && (
      <div className="card" style={{ borderStyle: "dashed", borderColor: "#d9a441" }}>
        <div className="row" style={{ gap: 8, marginBottom: 8 }}><FlaskConical size={18} color="var(--amber)" /><strong>{t("developmentTest")}</strong><span className="badge badge-amber">DEV</span></div>
        <p className="muted type-description">{t("developmentTestHint")}</p>
        <form className="row" onSubmit={addDevLabel}>
          <input className="input" style={{ maxWidth: 260 }} value={devLabel} onChange={(e) => setDevLabel(e.target.value)} placeholder="HELLO" aria-label={t("manualLabel")} maxLength={50} />
          <button className="btn btn-secondary" disabled={busy}>{t("addLabel")}</button>
        </form>
      </div>
    )}
    </div>
  );
}
