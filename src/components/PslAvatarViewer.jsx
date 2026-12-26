import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Play, Pause, RotateCcw, ChevronLeft, ChevronRight, Maximize, Minimize, PersonStanding, UserRound } from "lucide-react";
import { useSettings } from "../contexts/SettingsContext.jsx";
import { formatDuration } from "../utils/format.js";

const PslAvatarStage = lazy(() => import("./PslAvatarStage.jsx"));
const NO_ITEMS = [];
const DEMO = { kind: "technical", text: "Rig test", clipUrl: "/avatar/clips/rig-demo.json" };
const MOTION_QUERY = "(prefers-reduced-motion: reduce)";
const EMPTY_PROGRESS = { time: 0, duration: 0 };

function subscribeToMotionPreference(onChange) {
  const media = window.matchMedia(MOTION_QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function systemPrefersReducedMotion() {
  return window.matchMedia(MOTION_QUERY).matches;
}

export default function PslAvatarViewer({ items = NO_ITEMS, localClips, connected = false, compact = false, loading = false, workspace = false, idleHint = "Translate your message to start playback." }) {
  const { settings, t } = useSettings();
  const systemReducedMotion = useSyncExternalStore(subscribeToMotionPreference, systemPrefersReducedMotion);
  const reducedMotion = settings.reducedMotion || systemReducedMotion;
  const [loaded, setLoaded] = useState(false);
  const [demo, setDemo] = useState(false);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [replay, setReplay] = useState(0);
  const [clipState, setClipState] = useState("idle");
  const [progress, setProgress] = useState(EMPTY_PROGRESS);
  const [fullscreen, setFullscreen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const panel = useRef(null);
  const steps = useMemo(() => playbackSteps(items, localClips), [items, localClips]);
  const current = demo ? DEMO : steps[index];
  const playable = steps.some((step) => step.clipUrl);
  const hasClip = Boolean(current?.clipUrl);
  const canPlay = hasClip && (!workspace || (loaded && clipState === "ready"));
  const clipStateChanged = useCallback((state) => {
    setClipState(state);
    if (workspace && state !== "ready") setProgress(EMPTY_PROGRESS);
    if (state === "error" || state === "webgl") setPlaying(false);
  }, [workspace]);
  const reportProgress = useCallback((time, duration) => setProgress({ time, duration }), []);

  useEffect(() => {
    setIndex(0);
    setPlaying(false);
    setDemo(false);
    setReplay((value) => value + 1);
  }, [items]);

  const finished = useCallback(() => {
    if (demo || index >= steps.length - 1) {
      setPlaying(false);
      return;
    }
    setIndex(index + 1);
    setReplay((value) => value + 1);
    if (!steps[index + 1].clipUrl) setPlaying(false);
  }, [demo, index, steps]);

  const loadAvatar = useCallback(() => {
    const context = document.createElement("canvas").getContext("webgl2");
    if (!context) {
      setClipState("webgl");
    } else {
      context.getExtension("WEBGL_lose_context")?.loseContext();
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (!workspace || !window.matchMedia("(min-width: 961px) and (pointer: fine)").matches || navigator.connection?.saveData) return;
    const timer = window.setTimeout(loadAvatar, 0);
    return () => window.clearTimeout(timer);
  }, [workspace, loadAvatar]);

  useEffect(() => {
    if (!workspace) return;
    const syncFullscreen = () => setFullscreen(document.fullscreenElement === panel.current);
    document.addEventListener("fullscreenchange", syncFullscreen);
    return () => document.removeEventListener("fullscreenchange", syncFullscreen);
  }, [workspace]);

  useEffect(() => {
    if (expanded) panel.current?.scrollIntoView({ block: "start" });
  }, [expanded]);

  async function toggleFullscreen() {
    if (fullscreen) {
      await document.exitFullscreen().catch(() => {});
    } else if (expanded) {
      setExpanded(false);
    } else if (document.fullscreenEnabled && panel.current?.requestFullscreen) {
      try { await panel.current.requestFullscreen(); }
      catch { setExpanded(true); }
    } else {
      setExpanded(true);
    }
  }

  const step = (direction) => {
    setDemo(false);
    setPlaying(false);
    setIndex(Math.max(0, Math.min(steps.length - 1, index + direction)));
    setReplay((value) => value + 1);
  };

  const previous = (!workspace || steps.length > 1) && (
    <button className="btn btn-secondary btn-sm" onClick={() => step(-1)} disabled={index < 1 || (workspace && !playable)}
      aria-label={t("previous")}><ChevronLeft size={16} className="flip-rtl" aria-hidden="true" /></button>
  );
  const replayButton = (
    <button className="btn btn-secondary btn-sm" onClick={() => { setReplay((value) => value + 1); setPlaying(true); }}
      disabled={!canPlay} aria-label={workspace ? t("replay") : undefined} title={workspace ? t("replay") : undefined}>
      <RotateCcw size={16} aria-hidden="true" />{!workspace && t("replay")}
    </button>
  );

  return (
    <div className={workspace ? `card avatar-workspace${expanded ? " avatar-expanded" : ""}` : "stack"} ref={workspace ? panel : undefined}>
      {workspace && <div className="text-sign-card-head">
        <h2><UserRound size={22} aria-hidden="true" />{t("PSL avatar")}</h2>
        <button className="icon-btn" type="button" onClick={toggleFullscreen}
          aria-label={t(fullscreen || expanded ? "Restore avatar size" : "Expand avatar")}>
          {fullscreen || expanded ? <Minimize size={20} aria-hidden="true" /> : <Maximize size={20} aria-hidden="true" />}
        </button>
      </div>}
      <div className={loaded && clipState !== "webgl" ? "avatar-stage" : "avatar-stage avatar-placeholder"} style={loaded && compact ? { aspectRatio: "16 / 10" } : undefined}>
        {loaded && clipState !== "webgl" ? (
          <Suspense fallback={<p role="status">{t("avatarLoading")}</p>}>
            <PslAvatarStage clipUrl={current?.clipUrl} playing={playing} speed={speed} replay={replay}
              onEnded={finished} onClipState={clipStateChanged} onPlaybackProgress={workspace ? reportProgress : undefined} />
          </Suspense>
        ) : (
          <div className="avatar-status">
            <PersonStanding size={36} aria-hidden="true" />
            <p role={clipState === "webgl" ? "status" : undefined}>{t(clipState === "webgl" ? "avatarError" : loading ? "Translating" : playable ? "avatarReady" : connected ? "avatarNoClips" : workspace ? "Load the avatar to see its resting pose." : "Avatar preview appears here after translation.")}</p>
            {!loaded && (connected || workspace) && <button className="btn btn-secondary" onClick={loadAvatar}>
              {t("loadAvatar")}
            </button>}
          </div>
        )}
      </div>
      <p className="muted avatar-message" role="status">
        {demo ? t("rigTestNotice") : current && <bdi>{current.text}</bdi>}
        {workspace && loaded && !current && !loading && clipState !== "webgl" &&
          t(connected ? "avatarNoClips" : idleHint)}
        {!demo && steps.length > 1 && <small> · <bdi>{new Intl.NumberFormat(settings.uiLanguage).format(index + 1)} / {new Intl.NumberFormat(settings.uiLanguage).format(steps.length)}</bdi></small>}
        {!demo && current && !hasClip && <> · {t("avatarNoClips")}</>}
        {clipState === "loading" && <> · {t("avatarLoading")}</>}
        {clipState === "error" && <> · {t("avatarError")}</>}
      </p>
      {(workspace || (loaded && clipState !== "webgl")) && <div className="row avatar-controls" role="group" aria-label={t("avatar")}>
        {workspace ? replayButton : previous}
        <button className="btn btn-primary btn-sm" onClick={() => setPlaying(!playing)} disabled={!canPlay}
          aria-label={workspace ? t(playing ? "pause" : "play") : undefined} title={workspace ? t(playing ? "pause" : "play") : undefined}>
          {playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}{!workspace && t(playing ? "pause" : "play")}
        </button>
        {workspace ? previous : replayButton}
        {(!workspace || steps.length > 1) && <button className="btn btn-secondary btn-sm" onClick={() => step(1)} disabled={index >= steps.length - 1 || (workspace && !playable)}
          aria-label={t("next")}><ChevronRight size={16} className="flip-rtl" aria-hidden="true" /></button>}
        {workspace && <div className="avatar-progress">
          <progress value={progress.time} max={progress.duration || 1} aria-label={t("Playback progress")} />
          <span className="muted"><bdi>{formatDuration(Math.ceil(progress.duration), settings.uiLanguage)}</bdi></span>
        </div>}
        <label className="avatar-speed"><span className={workspace ? "sr-only" : undefined}>{t("playbackSpeed")}</span>{" "}
          <select className="select" value={speed} disabled={workspace && !canPlay} onChange={(e) => setSpeed(Number(e.target.value))}>
          {[0.5, 0.75, 1, 1.25].map((value) => <option key={value} value={value}>{value}×</option>)}
        </select></label>
        {!compact && !playable && loaded && clipState !== "webgl" && (!workspace || connected) && <button className="btn btn-ghost btn-sm avatar-rig-test" onClick={() => {
          setDemo(true);
          setReplay((value) => value + 1);
          setPlaying(!reducedMotion);
        }}>{t("rigTest")}</button>}
      </div>}
    </div>
  );
}

export function playbackSteps(items, localClips) {
  const steps = [];
  if (!Array.isArray(items)) return steps;
  for (const item of items.slice(0, 1000)) {
    const fingerspell = item?.kind === "fingerspell";
    const parts = fingerspell ? item.letters : [item];
    if (!Array.isArray(parts)) continue;
    for (const part of parts.slice(0, 1000 - steps.length)) {
      const text = fingerspell ? part?.letter : part?.text;
      if (typeof text !== "string") continue;
      const url = part.clipUrl;
      const allowed = typeof url === "string" && (/^\/avatar\/clips\/[A-Za-z0-9_-]+\.json$/.test(url)
        || (import.meta.env.DEV && url.startsWith("blob:") && localClips?.includes(url)));
      steps.push({ text, clipUrl: allowed ? url : undefined });
    }
    if (steps.length >= 1000) break;
  }
  return steps;
}

