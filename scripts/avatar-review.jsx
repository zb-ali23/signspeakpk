import React, { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { AuthProvider } from "../src/contexts/AuthContext.jsx";
import { SettingsProvider } from "../src/contexts/SettingsContext.jsx";
import { ToastProvider } from "../src/contexts/ToastContext.jsx";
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

function Review() {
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
  const clock = useRef({ phase: "ready", began: 0 });
  const step = steps[index];
  const start = step?.start ?? 0;
  const duration = step?.duration ?? 0;
  const clipUrl = clips[step?.clip];
  const reference = references[step?.reference];
  const playable = Boolean(clipUrl && reference);
  const blend = Math.min(ENTRY_BLEND_SECONDS, duration / 4);

  const stop = useCallback(() => {
    video.current?.pause();
    setPlaying(false);
  }, []);

  async function loadReview(selected) {
    stop();
    const files = [...selected];
    try {
      const manifest = files.find(file => file.name === "demo-review.json");
      const { steps: entries } = JSON.parse(await manifest.text());
      if (!Array.isArray(entries) || !entries.length || entries.some(item =>
        typeof item.label !== "string" || !Number.isFinite(item.start) || item.start < 0 ||
        !Number.isFinite(item.duration) || item.duration < .1 || item.duration > 15)) {
        throw new Error("Invalid review manifest.");
      }
      setClips(files.filter(file => file !== manifest));
      setSteps(entries);
      setIndex(0);
      setFrame(null);
      setState("Review files loaded.");
    } catch {
      setState("Select demo-review.json with the draft clips.");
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

  const unavailable = step && !playable;
  return <main>
    <h1>M6 avatar review</h1>
    <p>Private drafts. Fluent signer review pending.</p>
    <div className="controls">
      <label>Reference videos <input type="file" accept="video/mp4" multiple onChange={event => {
        stop();
        setReferences(event.target.files);
      }} /></label>
      <label>Draft clips and review manifest <input type="file" accept=".json" multiple
        onChange={event => loadReview(event.target.files)} /></label>
    </div>
    {!!steps.length && <>
      <div className="controls">
        <label>Conversation step <select value={index} onChange={event => showStep(Number(event.target.value))}>
          {steps.map(({ label }, idx) => <option key={idx} value={idx}>{idx + 1}. {label}</option>)}
        </select></label>
        <button type="button" onClick={() => {
          setContinuous(true);
          showStep(0);
          if (clips[steps[0].clip] && references[steps[0].reference]) setPlaying(true);
        }}>Play complete conversation</button>
        <button type="button" disabled={!playable} onClick={toggle}>{playing ? "Pause" : "Play"}</button>
        <button type="button" disabled={!playable} onClick={replay}>Replay clip</button>
        <label>Speed <select value={speed} onChange={event => setSpeed(Number(event.target.value))}>
          {[.5, .75, 1, 1.25].map(value => <option key={value} value={value}>{value}x</option>)}
        </select></label>
        <label><input type="checkbox" checked={continuous} onChange={event => setContinuous(event.target.checked)} />
          Continue through conversation</label>
        {playable && <label>Inspect clip time <input type="range" min="0" max={duration} step=".04"
          value={frame ?? position} onChange={event => {
            const next = Number(event.target.value);
            stop();
            clock.current.phase = "video";
            video.current.currentTime = start + next;
            setFrame(next);
            setPosition(next);
          }} /> <output>{(frame ?? position).toFixed(2)} s</output></label>}
      </div>
      <div className="review">
        <section className="panel"><h2>Reference</h2>
          <video ref={video} src={reference} muted playsInline preload="metadata"
            onLoadedMetadata={loadPosition} onSeeked={() => setSeekReady(true)}
            onTimeUpdate={() => {
              const time = Math.max(0, video.current.currentTime - start);
              setPosition(Math.min(duration, time));
              if (time >= duration) video.current.pause();
            }} />
        </section>
        <section className="panel"><h2>Avatar draft</h2><div className="stage">
          <PslAvatarStage clipUrl={playable ? clipUrl : null} replay={cycle} playing={playing && playable} speed={speed}
            playbackClock={playbackClock} frameTime={frame == null ? null : frame + blend}
            onEnded={completed} onClipState={onClipState} />
        </div></section>
      </div>
      {step.flags && Object.keys(step.flags).length > 0 && <details>
        <summary>Tracking corrections to review</summary>
        <ul>{Object.entries(step.flags).map(([reason, spans]) => <li key={reason}>
          {reason} ({spans.map(([from, to]) => from === to ? from.toFixed(2) :
            from.toFixed(2) + " to " + to.toFixed(2)).join(", ")} s)
        </li>)}</ul>
      </details>}
    </>}
    <p role="status" id="clip-status">{unavailable ? step.label + " is unavailable. Select another step to continue." : state}</p>
  </main>;
}

createRoot(document.getElementById("root")).render(<ToastProvider><AuthProvider>
  <SettingsProvider><Review /></SettingsProvider>
</AuthProvider></ToastProvider>);
