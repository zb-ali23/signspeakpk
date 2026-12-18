// DEVELOPMENT ONLY. Used when VITE_ENABLE_DEV_MOCKS=true so the interface can be explored
// before the backend exists. It stores text records in localStorage on this browser only.
// It never stores camera frames, landmarks or audio, and it provides NO real security.
const PREFIX = "ssp.devmock.";

export function devGet(key, fallback) {
  try {
    const v = localStorage.getItem(PREFIX + key);
    return v ? JSON.parse(v) : fallback;
  } catch { return fallback; }
}
export function devSet(key, value) {
  try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch { /* ignore */ }
}
export function devClearAll() {
  try {
    Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)).forEach((k) => localStorage.removeItem(k));
  } catch { /* ignore */ }
}
export const devDelay = (ms = 350) => new Promise((r) => setTimeout(r, ms));
export const devId = () => Math.random().toString(36).slice(2, 10);
