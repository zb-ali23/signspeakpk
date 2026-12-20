import { lazy, Suspense, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Play, Pause, RotateCcw, ChevronLeft, ChevronRight, PersonStanding } from "lucide-react";
import { useSettings } from "../contexts/SettingsContext.jsx";

const PslAvatarStage = lazy(() => import("./PslAvatarStage.jsx"));
const NO_ITEMS = [];
const DEMO = { kind: "technical", text: "Rig test", clipUrl: "/avatar/clips/rig-demo.json" };
const MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeToMotionPreference(onChange) {
  const media = window.matchMedia(MOTION_QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

function systemPrefersReducedMotion() {
  return window.matchMedia(MOTION_QUERY).matches;
}

export default function PslAvatarViewer({ items = NO_ITEMS, connected = false, compact = false, loading = false }) {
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
  const steps = useMemo(() => items.flatMap((item) => item.kind === "fingerspell" ?
    item.letters.map((letter) => ({ ...letter, text: letter.letter })) : [item]), [items]);
  const current = demo ? DEMO : steps[index];
  const playable = steps.some((step) => step.clipUrl);
  const hasClip = Boolean(current?.clipUrl);
  const clipStateChanged = useCallback((state) => {
    setClipState(state);
    if (state === "error" || state === "webgl") setPlaying(false);
  }, []);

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

  const loadAvatar = () => {
    const context = document.createElement("canvas").getContext("webgl2");
    if (!context) {
      setClipState("webgl");
    } else {
      context.getExtension("WEBGL_lose_context")?.loseContext();
    }
    setLoaded(true);
  };

  const step = (direction) => {
    setDemo(false);
    setPlaying(false);
    setIndex(Math.max(0, Math.min(steps.length - 1, index + direction)));
    setReplay((value) => value + 1);
  };

  return (
    <div className="stack">
      <div className={loaded && clipState !== "webgl" ? "avatar-stage" : "avatar-stage avatar-placeholder"} style={loaded && compact ? { aspectRatio: "16 / 10" } : undefined}>
        {loaded && clipState !== "webgl" ? (
          <Suspense fallback={<p role="status">{t("avatarLoading")}</p>}>
            <PslAvatarStage clipUrl={current?.clipUrl} playing={playing} speed={speed} replay={replay}
              onEnded={finished} onClipState={clipStateChanged} />
          </Suspense>
        ) : (
          <div className="avatar-status">
            <PersonStanding size={36} aria-hidden="true" />
            <p role={clipState === "webgl" ? "status" : undefined}>{t(clipState === "webgl" ? "avatarError" : loading ? "Translating" : playable ? "avatarReady" : connected ? "avatarNoClips" : "Avatar preview appears here after translation.")}</p>
            {!loaded && connected && <button className="btn btn-secondary" onClick={loadAvatar}>
              {t("loadAvatar")}
            </button>}
          </div>
        )}
      </div>
      <p className="muted avatar-message" role="status">
        {demo ? t("rigTestNotice") : current && <bdi>{current.text}</bdi>}
        {!demo && steps.length > 1 && <small> · <bdi>{new Intl.NumberFormat(settings.uiLanguage).format(index + 1)} / {new Intl.NumberFormat(settings.uiLanguage).format(steps.length)}</bdi></small>}
        {!demo && current && !hasClip && <> · {t("avatarNoClips")}</>}
        {clipState === "loading" && <> · {t("avatarLoading")}</>}
        {clipState === "error" && <> · {t("avatarError")}</>}
      </p>
      {loaded && clipState !== "webgl" && <div className="row avatar-controls" role="group" aria-label={t("avatar")}>
        <button className="btn btn-secondary btn-sm" onClick={() => step(-1)} disabled={index < 1}
          aria-label={t("previous")}><ChevronLeft size={16} className="flip-rtl" /></button>
        <button className="btn btn-primary btn-sm" onClick={() => setPlaying(!playing)} disabled={!hasClip}>
          {playing ? <Pause size={16} /> : <Play size={16} />}{t(playing ? "pause" : "play")}
        </button>
        <button className="btn btn-secondary btn-sm" onClick={() => { setReplay((value) => value + 1); setPlaying(true); }}
          disabled={!hasClip}><RotateCcw size={16} />{t("replay")}</button>
        <button className="btn btn-secondary btn-sm" onClick={() => step(1)} disabled={index >= steps.length - 1}
          aria-label={t("next")}><ChevronRight size={16} className="flip-rtl" /></button>
        <label>{t("playbackSpeed")} <select className="select" value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
          {[0.5, 0.75, 1, 1.25].map((value) => <option key={value} value={value}>{value}×</option>)}
        </select></label>
        {!compact && !playable && <button className="btn btn-ghost btn-sm" onClick={() => {
          setDemo(true);
          setReplay((value) => value + 1);
          setPlaying(!reducedMotion);
        }}>{t("rigTest")}</button>}
      </div>}
    </div>
  );
}

