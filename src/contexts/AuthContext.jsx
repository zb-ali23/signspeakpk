// Frontend session state. The server is the authority for authentication and roles (SRS FR 02, FR 03).
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { authService } from "../services/authService.js";
import { useIdleTimer } from "../hooks/useIdleTimer.js";
import { IDLE_TIMEOUT_MINUTES } from "../config/api.js";
import { useToast } from "./ToastContext.jsx";

const AuthContext = createContext(null);
const AUTH_EVENT_KEY = "ssp.auth-event";

export function AuthProvider({ children }) {
  const { clearToasts } = useToast();
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sessionNotice, setSessionNotice] = useState("");
  const [remembered, setRemembered] = useState(() => authService.remembered());
  const revision = useRef(0);
  const changing = useRef(false);
  const channel = useRef(null);
  const owner = useRef(null);

  const publish = useCallback((event) => {
    if (channel.current) {
      channel.current.postMessage(event);
      return;
    }
    try {
      localStorage.setItem(AUTH_EVENT_KEY, event);
      localStorage.removeItem(AUTH_EVENT_KEY);
    } catch { /* Storage may be disabled. Protected API calls still verify the session. */ }
  }, []);

  const applyUser = useCallback((next) => {
    if (owner.current !== (next?.id ?? null)) clearToasts();
    owner.current = next?.id ?? null;
    setUser(next);
    setRemembered(authService.remembered());
  }, [clearToasts]);

  const clearUser = useCallback((notice = "") => {
    revision.current++;
    authService.clearSession();
    clearToasts();
    applyUser(null);
    setSessionNotice(notice);
    setLoading(false);
  }, [applyUser, clearToasts]);

  useEffect(() => {
    const hydrate = () => {
      if (changing.current) return;
      const requestId = ++revision.current;
      const isCurrent = () => requestId === revision.current;
      setLoading(true);
      authService.currentUser(isCurrent).then((next) => {
        if (isCurrent()) applyUser(next || null);
      }).catch(() => {
        if (isCurrent()) clearUser();
      }).finally(() => { if (isCurrent()) setLoading(false); });
    };
    const freeze = (event) => {
      if (!event.persisted) return;
      ++revision.current;
      document.documentElement.setAttribute("data-session-paused", "");
    };
    const resume = (event) => {
      if (!event.persisted) return;
      if (changing.current) setLoading(true);
      else hydrate();
    };
    try { channel.current = new BroadcastChannel("ssp-auth"); }
    catch { /* server revalidation still applies */ }
    const onAuthEvent = (event) => {
      if (changing.current) return;
      if (event === "logout") clearUser();
      if (event === "refresh") hydrate();
    };
    const onStorage = (event) => {
      if (event.key === AUTH_EVENT_KEY && event.storageArea === localStorage) onAuthEvent(event.newValue);
    };
    const usesStorage = !channel.current;
    if (usesStorage) window.addEventListener("storage", onStorage);
    else channel.current.onmessage = ({ data }) => onAuthEvent(data);
    hydrate();
    window.addEventListener("ssp-session-changed", hydrate);
    window.addEventListener("pagehide", freeze);
    window.addEventListener("pageshow", resume);
    return () => {
      ++revision.current;
      channel.current?.close();
      channel.current = null;
      if (usesStorage) window.removeEventListener("storage", onStorage);
      window.removeEventListener("ssp-session-changed", hydrate);
      window.removeEventListener("pagehide", freeze);
      window.removeEventListener("pageshow", resume);
    };
  }, [applyUser, clearUser]);

  useLayoutEffect(() => {
    if (!loading) document.documentElement.removeAttribute("data-session-paused");
  }, [loading]);

  const login = useCallback(async (email, password, remember = false) => {
    changing.current = true;
    ++revision.current;
    try {
      const next = await authService.login(email, password, remember);
      applyUser(next);
      setSessionNotice("");
      publish("refresh");
      return next;
    } finally {
      changing.current = false;
      setLoading(false);
    }
  }, [applyUser, publish]);

  const logout = useCallback(async (notice = "", options) => {
    changing.current = true;
    ++revision.current;
    try {
      await authService.logout(options);
      clearUser(notice);
      publish("logout");
    } finally {
      changing.current = false;
      setLoading(false);
    }
  }, [clearUser, publish]);

  const updateUser = useCallback((patch) => {
    setUser((u) => (u ? { ...u, ...patch } : u));
    setRemembered(authService.remembered());
    publish("refresh");
  }, [publish]);

  // SRS FR 41: end an idle session. Remembered logins keep the browser session alive; the server
  // still expires them after SSP_SESSION_REMEMBER_SECONDS. The final timeout value is OI 15.
  useIdleTimer(Boolean(user) && !remembered, IDLE_TIMEOUT_MINUTES * 60 * 1000, () => {
    logout("idle").catch(() => clearUser("idle"));
  });

  const value = useMemo(() => ({ user, loading, login, logout, updateUser, sessionNotice, setSessionNotice, isAdmin: user?.role === "admin" }), [user, loading, login, logout, updateUser, sessionNotice]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
