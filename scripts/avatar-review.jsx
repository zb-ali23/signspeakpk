import React, { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { AuthProvider, useAuth } from "../src/contexts/AuthContext.jsx";
import { SettingsProvider, useSettings } from "../src/contexts/SettingsContext.jsx";
import { ToastProvider } from "../src/contexts/ToastContext.jsx";
import LocalFilePicker from "../src/components/LocalFilePicker.jsx";
import LanguageSelector from "../src/components/LanguageSelector.jsx";
import { PageLoader } from "../src/components/Feedback.jsx";
import { readReviewJson, checkDraftFiles, checkReferenceVideos } from "../src/avatar/reviewFiles.js";
import "../src/styles/global.css";
import "../src/styles/workspace.css";
import "../src/styles/motion.css";
import PslAvatarStage from "../src/components/PslAvatarStage.jsx";
import { ENTRY_BLEND_SECONDS } from "../src/avatar/keyframes.js";

function useLocalFiles() {
  const [files, setFiles] = useState({});
  const [urls, setUrls] = useState({});
  useEffect(() => {
    const next = Object.fromEntries(Object.entries(files).map(([name, file]) => [name, URL.createObjectURL(file)]));
    setUrls(next);
    return () => Object.values(next).forEach(URL.revokeObjectURL);
  }, [files]);
  return [urls, (selected) => setFiles(Object.fromEntries([...selected].map(file => [file.name, file])))];
}

function PrivateReview() {
  const { user, loading } = useAuth();
  const { t } = useSettings();
  useEffect(() => { document.title = t("M6 avatar review"); }, [t]);
  if (loading) return <PageLoader />;
  if (!user?.profile || user.mustChangePassword || user.mfaRequired) return (
    <main className="content review-main workspace-content motion-page">
      <section className="card stack">
        <h1>{t("M6 avatar review")}</h1>
        <p>{t("Sign in to open the private review tool.")}</p>
        <a className="btn btn-primary" href={user ? "/app" : "/login"}>{t(user ? "Go to dashboard" : "signIn")}</a>
      </section>
    </main>
  );
  return <Review />;
}

function Review() {
  const { settings, t, update } = useSettings();
  const number = new Intl.NumberFormat(settings.uiLanguage, { maximumFractionDigits: 2 });
  const fileVersion = useRef(0);
  const [rejectedFiles, setRejectedFiles] = useState([]);
  const [reviewBusy, setReviewBusy] = useState(false);
  const [referenceError, setReferenceError] = useState(null);
  const [rejectedReferences, setRejectedReferences] = useState([]);
  const [references, setReferences] = useLocalFiles();
  const [clips, setClips] = useLocalFiles();
  const [steps, setSteps] = useState([]);
  const [index, setIndex] = useState(0);
  const [state, setState] = useState("Load the review files.");
  const [readyUrl, setReadyUrl] = useState(null);
  const [seekReady, setSeekReady] = useState(false);
  const [cycle, setCycle] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [continuous, setContinuous] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [frame, setFrame] = useState(null);
  const [position, setPosition] = useState(0);
  const video = useRef(null);
  const referenceCheck = useRef(null);
  const clock = useRef({ phase: "ready", began: 0 });
  const step = steps[index];
  const start = step?.start ?? 0;
  const duration = step?.duration ?? 0;
  const clipUrl = clips[step?.clip];
  const reference = references[step?.reference];
  const playable = Boolean(clipUrl && reference && referenceError !== reference);
  const blend = Math.min(ENTRY_BLEND_SECONDS, duration / 4);

  const stop = useCallback(() => {
    video.current?.pause();
    setPlaying(false);
  }, []);

  useEffect(() => () => referenceCheck.current?.abort(), []);

  async function selectReferences(files) {
    stop();
    referenceCheck.current?.abort();
    const controller = new AbortController();
    referenceCheck.current = controller;
    setReferenceError(null);
    setRejectedReferences([]);
    setReferences([]);
    const { accepted, rejected } = await checkReferenceVideos(files, controller.signal);
    if (controller.signal.aborted) return;
    setReferences(accepted);
    setRejectedReferences(rejected);
  }

  async function loadReview(files) {
    stop();
    const version = ++fileVersion.current;
    setReviewBusy(true);
    setRejectedFiles([]);
    try {
      const manifest = files.find(file => file.name === "demo-review.json");
      const { steps: entries } = await readReviewJson(manifest);
      if (!Array.isArray(entries) || !entries.length || entries.some(item =>
        !item || typeof item.label !== "string" || typeof item.clip !== "string" ||
        typeof item.reference !== "string" || (item.flags && (typeof item.flags !== "object" ||
          Object.values(item.flags).some(spans => !Array.isArray(spans) || spans.some(span =>
            !Array.isArray(span) || span.length !== 2 || !span.every(Number.isFinite))))) ||
        !Number.isFinite(item.start) || item.start < 0 ||
        !Number.isFinite(item.duration) || item.duration < .1 || item.duration > 15)) {
        throw new Error("Invalid review manifest.");
      }
      const { accepted, rejected } = await checkDraftFiles(files.filter(file => file !== manifest));
      if (version !== fileVersion.current) return;
      setClips(accepted);
      setRejectedFiles(rejected);
      setSteps(entries);
      setIndex(0);
      setFrame(null);
      setPosition(0);
      setCycle(value => value + 1);
      setState("Review files loaded.");
    } catch {
      if (version === fileVersion.current) setState("Select a valid demo-review.json with the draft clips.");
    } finally {
      if (version === fileVersion.current) setReviewBusy(false);
    }
  }

  function showStep(next, resume = false) {
    if (!resume) stop();
    setFrame(null);
    setPosition(0);
    setIndex(next);
    setCycle(value => value + 1);
    if (resume && (!clips[steps[next]?.clip] || !references[steps[next]?.reference])) stop();
  }

  const loadPosition = useCallback(() => {
    if (!video.current || !Number.isFinite(video.current.duration)) return;
    if (video.current.duration + .04 < start + duration) {
      stop();
      setState("The reference is shorter than this excerpt.");
      return;
    }
    if (Math.abs(video.current.currentTime - start) < .005) setSeekReady(true);
    else video.current.currentTime = start;
  }, [duration, start, stop]);

  useEffect(() => {
    setSeekReady(false);
    clock.current = { phase: "ready", began: 0 };
    const media = video.current;
    if (!media) return;
    media.pause();
    if (media.readyState >= 1) loadPosition();
  }, [reference, cycle, loadPosition]);

  const onClipState = useCallback((value, url) => {
    setState(value);
    if (value === "ready") setReadyUrl(url);
    else if (value === "loading" || value === "idle") setReadyUrl(null);
    if (value === "error" || value === "webgl") stop();
  }, [stop]);

  useEffect(() => {
    const media = video.current;
    if (!media) return;
    media.playbackRate = speed;
    if (!playing || !seekReady || readyUrl !== clipUrl) return;
    if (clock.current.phase === "video") {
      media.play().catch(stop);
      return;
    }
    clock.current = { phase: "entry", began: performance.now(), speed };
    const timer = setTimeout(() => {
      clock.current.phase = "video";
      media.play().catch(stop);
    }, blend * 1000 / speed);
    return () => clearTimeout(timer);
  }, [blend, clipUrl, cycle, playing, readyUrl, seekReady, speed, stop]);

  const playbackClock = useCallback(() => {
    const active = clock.current;
    if (active.phase === "ready") return 0;
    if (active.phase === "entry") return Math.min(blend, (performance.now() - active.began) * active.speed / 1000);
    const elapsed = (video.current?.currentTime ?? start) - start;
    return blend + (elapsed >= duration - .005 ? duration : Math.max(0, elapsed));
  }, [blend, duration, start]);

  function completed() {
    if (continuous && index + 1 < steps.length) showStep(index + 1, true);
    else stop();
  }

  function toggle() {
    if (playing) return stop();
    if (position >= duration - .015) return replay();
    setFrame(null);
    setPlaying(true);
  }

  function replay() {
    showStep(index);
    setPlaying(true);
  }

  const missingFiles = step ? [!clipUrl && step.clip, !reference && step.reference].filter(Boolean) : [];
  return <main className="content review-main workspace-content stack motion-page">
    <header className="page-head">
      <div><h1>{t("M6 avatar review")}</h1><p>{t("Private drafts. Fluent signer review pending.")}</p></div>
      <div className="row">
        <LanguageSelector compact value={settings.uiLanguage} label={t("interfaceLanguage")} onChange={language => update({ uiLanguage: language })} />
        <a className="btn btn-secondary" href="/app/m6-review">{t("Private M6 prototype")}</a>
      </div>
    </header>
    <div className="card review-file-grid">
      <LocalFilePicker label={t("Reference videos")} hint={t("Select local MP4 files for comparison.")} accept="video/mp4"
        count={Object.keys(references).length} onPick={selectReferences} />
      {rejectedReferences.length > 0 && <p role="alert">{t("Invalid or unsupported reference videos:")} <bdi>{rejectedReferences.join(", ")}</bdi></p>}
      <LocalFilePicker label={t("Draft clips and review manifest")} hint={t("Select demo-review.json together with the local draft files.")}
        accept=".json" count={Object.keys(clips).length} onPick={loadReview} />
    </div>
    <p role="status">{t(reviewBusy ? "Checking draft files" : state)}</p>
    {rejectedFiles.length > 0 && <p className="field-error" role="alert">{t("Invalid or unsupported draft files:")} <bdi>{rejectedFiles.join(", ")}</bdi></p>}
    {missingFiles.length > 0 && <p className="muted" role="status">{t("Missing comparison files:")} <bdi>{missingFiles.join(", ")}</bdi></p>}
    {!!steps.length && <>
      <div className="row review-controls">
        <label>{t("Conversation step")} <select className="select" value={index} onChange={event => showStep(Number(event.target.value))}>
          {steps.map(({ label }, idx) => <option key={idx} value={idx}>{number.format(idx + 1)}. {label}</option>)}
        </select></label>
        <button type="button" className="btn btn-primary" disabled={!clips[steps[0].clip] || !references[steps[0].reference] || referenceError === references[steps[0].reference]} onClick={() => {
          setContinuous(true);
          showStep(0);
          if (clips[steps[0].clip] && references[steps[0].reference]) setPlaying(true);
        }}>{t("Play complete conversation")}</button>
        <button className="btn btn-secondary" type="button" disabled={!playable} onClick={toggle}>{t(playing ? "pause" : "play")}</button>
        <button className="btn btn-secondary" type="button" disabled={!playable} onClick={replay}>{t("replay")}</button>
        <label>{t("playbackSpeed")} <select className="select" value={speed} onChange={event => setSpeed(Number(event.target.value))}>
          {[.5, .75, 1, 1.25].map(value => <option key={value} value={value}>{number.format(value)}×</option>)}
        </select></label>
        <label><input type="checkbox" checked={continuous} onChange={event => setContinuous(event.target.checked)} />
          {t("Continue through conversation")}</label>
        {playable && <label>{t("Inspect clip time")} <input type="range" min="0" max={duration} step=".04"
          value={frame ?? position} onChange={event => {
            const next = Number(event.target.value);
            stop();
            clock.current.phase = "video";
            video.current.currentTime = start + next;
            setFrame(next);
            setPosition(next);
          }} /> <output><bdi>{number.format(frame ?? position)}</bdi></output></label>}
      </div>
      <div className="review-file-grid">
        <section className="card"><h2>{t("Reference")}</h2>
          <video className="review-video" aria-label={t("Reference")} ref={video} src={reference} muted playsInline preload="metadata"
            onError={() => { stop(); setReferenceError(reference); setState("The selected reference video could not be opened."); }}
            onLoadedMetadata={loadPosition} onSeeked={() => setSeekReady(true)}
            onTimeUpdate={() => {
              const time = Math.max(0, video.current.currentTime - start);
              setPosition(Math.min(duration, time));
              if (time >= duration) video.current.pause();
            }} />
        </section>
        <section className="card"><h2>{t("Avatar draft")}</h2><div className="avatar-stage">
          <PslAvatarStage clipUrl={playable ? clipUrl : null} replay={cycle} playing={playing && playable} speed={speed}
            playbackClock={playbackClock} frameTime={frame == null ? null : frame + blend}
            onEnded={completed} onClipState={onClipState} />
        </div></section>
      </div>
      {step.flags && Object.keys(step.flags).length > 0 && <details>
        <summary>{t("Tracking corrections to review")}</summary>
        <ul>{Object.entries(step.flags).map(([reason, spans]) => <li key={reason}>
          {reason} ({spans.map(([from, to]) => from === to ? from.toFixed(2) :
            from.toFixed(2) + " to " + to.toFixed(2)).join(", ")} s)
        </li>)}</ul>
      </details>}
    </>}
  </main>;
}

createRoot(document.getElementById("root")).render(<ToastProvider><AuthProvider>
  <SettingsProvider><PrivateReview /></SettingsProvider>
</AuthProvider></ToastProvider>);
