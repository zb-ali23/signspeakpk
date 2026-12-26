// Central configuration. All values come from Vite environment variables (see .env.example).
// No secret keys belong here: everything in a Vite build is visible in the browser.

import { configuredEndpoint } from "../utils/navigation.js";

const env = import.meta.env;

export const API_BASE_URL = configuredEndpoint(env.VITE_API_BASE_URL || "/api", env.DEV ? ["http:", "https:"] : ["https:"]);
export const SIGNALING_URL = configuredEndpoint(env.VITE_SIGNALING_URL || "", env.DEV ? ["ws:", "wss:"] : ["wss:"]);
export const ICE_SERVERS = (env.VITE_ICE_SERVERS ?? (env.DEV ? "stun:stun.l.google.com:19302" : ""))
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
  logoutAll: "/auth/logout-all",
  sessions: "/auth/sessions",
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
