// Small fetch wrapper used by every service. Adds CSRF protection, JSON handling,
// timeouts and readable errors. Replace or extend here when the backend contract is final.
import { API_BASE_URL } from "../config/api.js";

let csrfToken;
let sessionRequests = new AbortController();
export function setCsrfToken(value) {
  if (csrfToken === value) return;
  csrfToken = value;
  sessionRequests.abort();
  sessionRequests = new AbortController();
}

export class ApiError extends Error {
  constructor(message, { status = 0, code = "network", details } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export async function request(path, { method = "GET", body, timeout = 15000, headers = {}, raw = false } = {}) {
  if (!API_BASE_URL) throw new ApiError("Backend URL is not configured (VITE_API_BASE_URL).", { code: "not_configured" });
  const ctrl = new AbortController();
  const authorizedToken = csrfToken;
  const signal = authorizedToken ? AbortSignal.any([ctrl.signal, sessionRequests.signal]) : ctrl.signal;
  const timer = setTimeout(() => ctrl.abort(), timeout);
  const isForm = body instanceof FormData || body instanceof Blob;
  let res;
  try {
    res = await fetch(API_BASE_URL + path, {
      method,
      signal,
      credentials: "include",
      redirect: "error",
      cache: "no-store",
      headers: {
        Accept: "application/json",
        ...(body && !isForm ? { "Content-Type": "application/json" } : {}),
        ...(authorizedToken ? { "X-CSRF-Token": authorizedToken } : {}),
        ...headers,
      },
      body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
    });
  } catch (e) {
    clearTimeout(timer);
    if (e.name === "AbortError") throw new ApiError("The server did not respond in time.", { code: "timeout" });
    throw new ApiError("Cannot reach the SignSpeakPK server. Check that the backend is running.", { code: "network" });
  }
  clearTimeout(timer);
  if (res.headers.get("X-Session-Changed") === "true" && authorizedToken === csrfToken && typeof window !== "undefined") {
    window.dispatchEvent(new Event("ssp-session-changed"));
  }
  if (raw && res.ok) return res;
  let data = null;
  const text = await res.text();
  if (text) {
    try { data = JSON.parse(text); } catch { /* A proxy may return an HTML error page. */ }
  }
  if (!res.ok) {
    const message = (data && (data.message || data.detail)) || "Request failed.";
    throw new ApiError(typeof message === "string" ? message : "Request failed.", { status: res.status, code: res.status === 401 ? "unauthorized" : res.status === 403 ? "forbidden" : res.status === 409 ? "conflict" : res.status === 429 ? "locked" : "http", details: data });
  }
  return data;
}
