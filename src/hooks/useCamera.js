// Real webcam access through the MediaDevices API. Frames stay in the browser unless a
// recognition session sends them to the backend; nothing is recorded or stored (SRS BR 03).
import { useCallback, useEffect, useRef, useState } from "react";
import { mediaErrorKey, mediaSupported } from "./useMediaDevices.js";

export function useCamera({ deviceId, audio = false } = {}) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [state, setState] = useState("off"); // off | starting | on | error
  const [error, setError] = useState(null);

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setState("off");
  }, []);

  const start = useCallback(async (overrideId) => {
    if (!mediaSupported()) { setError("notSupported"); setState("error"); return null; }
    setState("starting");
    setError(null);
    try {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      const id = overrideId ?? deviceId;
      const stream = await navigator.mediaDevices.getUserMedia({
        video: id ? { deviceId: { exact: id }, width: { ideal: 1280 }, height: { ideal: 720 } } : { width: { ideal: 1280 }, height: { ideal: 720 } },
        audio,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setState("on");
      return stream;
    } catch (e) {
      setError(mediaErrorKey(e));
      setState("error");
      return null;
    }
  }, [deviceId, audio]);

  useEffect(() => () => streamRef.current?.getTracks().forEach((t) => t.stop()), []);

  // Capture one compressed frame (for sending to the recognition backend).
  const captureFrame = useCallback((quality = 0.7, maxWidth = 640) => new Promise((resolve) => {
    const v = videoRef.current;
    if (!v || !v.videoWidth) return resolve(null);
    const scale = Math.min(1, maxWidth / v.videoWidth);
    const c = document.createElement("canvas");
    c.width = Math.round(v.videoWidth * scale);
    c.height = Math.round(v.videoHeight * scale);
    c.getContext("2d").drawImage(v, 0, 0, c.width, c.height);
    c.toBlob((b) => resolve(b), "image/jpeg", quality);
  }), []);

  return { videoRef, stream: streamRef, state, error, start, stop, captureFrame };
}
