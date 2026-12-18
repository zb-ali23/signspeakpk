import { useEffect, useRef } from "react";

export function useIdleTimer(active, timeoutMs, onIdle) {
  const cb = useRef(onIdle);
  cb.current = onIdle;
  useEffect(() => {
    if (!active || !timeoutMs) return undefined;
    let timer;
    const reset = () => { clearTimeout(timer); timer = setTimeout(() => cb.current(), timeoutMs); };
    const events = ["mousemove", "keydown", "pointerdown", "scroll", "touchstart"];
    events.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    reset();
    return () => { clearTimeout(timer); events.forEach((e) => window.removeEventListener(e, reset)); };
  }, [active, timeoutMs]);
}
