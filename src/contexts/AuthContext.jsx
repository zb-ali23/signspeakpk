// Frontend session state. The server is the authority for authentication and roles (SRS FR 02, FR 03).
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { authService } from "../services/authService.js";
import { useIdleTimer } from "../hooks/useIdleTimer.js";
import { IDLE_TIMEOUT_MINUTES } from "../config/api.js";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sessionNotice, setSessionNotice] = useState("");
  const [remembered, setRemembered] = useState(() => authService.remembered());

  useEffect(() => {
    let alive = true;
    const hydrate = () => authService.currentUser()
      .then((u) => {
        if (!alive) return;
        setUser(u || null);
        setRemembered(authService.remembered());
      })
      .catch(() => { if (alive) setUser(null); })
      .finally(() => { if (alive) setLoading(false); });
    hydrate();
    const refreshSession = () => { setLoading(true); hydrate(); };
    window.addEventListener("ssp-session-changed", refreshSession);
    return () => {
      alive = false;
      window.removeEventListener("ssp-session-changed", refreshSession);
    };
  }, []);

  const login = useCallback(async (email, password, remember = false) => {
    const u = await authService.login(email, password, remember);
    setUser(u);
    setRemembered(authService.remembered());
    setSessionNotice("");
    return u;
  }, []);

  const logout = useCallback(async (notice = "") => {
    await authService.logout();
    setUser(null);
    setRemembered(false);
    setSessionNotice(notice);
  }, []);

  const updateUser = useCallback((patch) => {
    setUser((u) => (u ? { ...u, ...patch } : u));
    setRemembered(authService.remembered());
  }, []);

  // SRS FR 41: end an idle session. Remembered logins keep the browser session alive; the server
  // still expires them after SSP_SESSION_REMEMBER_SECONDS. The final timeout value is OI 15.
  useIdleTimer(Boolean(user) && !remembered, IDLE_TIMEOUT_MINUTES * 60 * 1000, () => {
    logout("idle").catch(() => { setUser(null); setSessionNotice("idle"); });
  });

  const value = useMemo(() => ({ user, loading, login, logout, updateUser, sessionNotice, setSessionNotice, isAdmin: user?.role === "admin" }), [user, loading, login, logout, updateUser, sessionNotice]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
