// Real webcam access through the MediaDevices API. Frames stay in the browser unless a
// recognition session sends them to the backend; nothing is recorded or stored (SRS BR 03).
import { useCallback, useEffect, useRef, useState } from "react";
import { mediaErrorKey, mediaSupported } from "./useMediaDevices.js";

export function useCamera({ deviceId, audio = false } = {}) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const acquisition = useRef(0);
  const detach = useRef(null);
  const [state, setState] = useState("off"); // off | starting | on | error
  const [error, setError] = useState(null);

  const release = useCallback(() => {
    acquisition.current++;
    detach.current?.();
    detach.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const stop = useCallback(() => {
    release();
    setState("off");
  }, [release]);

  const start = useCallback(async (overrideId) => {
    release();
    const attempt = acquisition.current;
    if (!mediaSupported()) { setError("notSupported"); setState("error"); return null; }
    setState("starting");
    setError(null);
    try {
      const id = overrideId ?? deviceId;
      const stream = await navigator.mediaDevices.getUserMedia({
        video: id ? { deviceId: { exact: id }, width: { ideal: 1280 }, height: { ideal: 720 } } : { width: { ideal: 1280 }, height: { ideal: 720 } },
        audio,
      });
      if (attempt !== acquisition.current) {
        stream.getTracks().forEach((track) => track.stop());
        return null;
      }
      streamRef.current = stream;
      const ended = () => {
        release();
        setError("deviceNotFound");
        setState("error");
      };
      const tracks = stream.getTracks();
      tracks.forEach(track => track.addEventListener("ended", ended));
      detach.current = () => tracks.forEach(track => track.removeEventListener("ended", ended));
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      if (attempt !== acquisition.current) return null;
      setState("on");
      return stream;
    } catch (e) {
      if (attempt !== acquisition.current) return null;
      release();
      setError(mediaErrorKey(e));
      setState("error");
      return null;
    }
  }, [deviceId, audio, release]);

  useEffect(() => {
    window.addEventListener("pagehide", stop);
    return () => {
      window.removeEventListener("pagehide", stop);
      release();
    };
  }, [release, stop]);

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
