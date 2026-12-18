import { useCallback, useEffect, useState } from "react";

export function mediaSupported() {
  return typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);
}

// Lists cameras and microphones. Labels appear only after the user has granted permission once.
export function useMediaDevices() {
  const [devices, setDevices] = useState({ cameras: [], microphones: [], speakers: [] });
  const refresh = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      setDevices({
        cameras: list.filter((d) => d.kind === "videoinput"),
        microphones: list.filter((d) => d.kind === "audioinput"),
        speakers: list.filter((d) => d.kind === "audiooutput"),
      });
    } catch { /* ignore */ }
  }, []);
  useEffect(() => {
    refresh();
    navigator.mediaDevices?.addEventListener?.("devicechange", refresh);
    return () => navigator.mediaDevices?.removeEventListener?.("devicechange", refresh);
  }, [refresh]);
  return { ...devices, refresh };
}

export function mediaErrorKey(err) {
  const name = err?.name || "";
  if (name === "NotAllowedError" || name === "SecurityError") return "permissionDenied";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "deviceNotFound";
  if (name === "NotReadableError") return "deviceBusy";
  if (!mediaSupported()) return "notSupported";
  return "unknown";
}

export const MEDIA_ERROR_TEXT = {
  permissionDenied: "Permission was denied. Allow camera or microphone access in your browser's site settings, then try again.",
  deviceNotFound: "No suitable device was found. Connect a camera or microphone and try again.",
  deviceBusy: "The device is being used by another application. Close it and try again.",
  notSupported: "This browser does not support camera or microphone access. Use a current version of Chrome, Edge or Firefox over HTTPS or localhost.",
  unknown: "The device could not be started. Please try again.",
};
