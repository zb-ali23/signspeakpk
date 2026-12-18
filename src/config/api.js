// Central configuration. All values come from Vite environment variables (see .env.example).
// No secret keys belong here: everything in a Vite build is visible in the browser.

const env = import.meta.env;

export const API_BASE_URL = (env.VITE_API_BASE_URL || "/api").replace(/\/$/, "");
export const SIGNALING_URL = env.VITE_SIGNALING_URL || "";
export const ICE_SERVERS = (env.VITE_ICE_SERVERS || "")
  .split(",")
  .map((u) => u.trim())
  .filter(Boolean)
  .map((urls) => ({ urls }));
export const IDLE_TIMEOUT_MINUTES = Number(env.VITE_IDLE_TIMEOUT_MINUTES || 30);
export const DEV_MOCKS = env.DEV && String(env.VITE_ENABLE_DEV_MOCKS).toLowerCase() === "true";

// Backend endpoints in one place, so the API contract can be changed without touching pages.
export const ENDPOINTS = {
  login: "/auth/login",
  logout: "/auth/logout",
  register: "/auth/register",
  me: "/auth/me",
  changePassword: "/auth/change-password",
  profile: "/users/me",
  settings: "/users/me/settings",
  recognitionStart: "/recognition/sessions",
  recognitionEnd: (id) => `/recognition/sessions/${id}/end`,
  sentence: "/language/sentence",
  translateText: "/translate/text-to-sign",
  vocabulary: "/vocabulary",
  speechTts: "/speech/tts",
  speechStt: "/speech/stt",
  history: "/history",
  historyItem: (id) => `/history/${id}`,
  feedback: "/feedback",
  adminUsers: "/admin/users",
  adminAudit: "/admin/audit",
  health: "/health",
};
