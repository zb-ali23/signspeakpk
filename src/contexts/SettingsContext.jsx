import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { STRINGS } from "../i18n/strings.js";
import { useAuth } from "./AuthContext.jsx";
import { useToast } from "./ToastContext.jsx";
import { DEV_MOCKS } from "../config/api.js";
import { request } from "../services/http.js";

const KEY = "ssp.settings";
export const DEFAULT_SETTINGS = {
  uiLanguage: "en", outputLanguage: "ur", cameraId: "", micId: "", speechEnabled: false,
  speechRate: 1, speechVoice: "default", voiceURI: "", saveHistory: false, fontScale: 1,
  highContrast: false, reducedMotion: false,
};
const DEVICE_KEYS = ["cameraId", "micId", "voiceURI"];
const SettingsContext = createContext(null);

function loadDevice() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "{}");
    const keys = DEV_MOCKS ? Object.keys(DEFAULT_SETTINGS) : [...DEVICE_KEYS, "uiLanguage"];
    return Object.fromEntries(keys.filter((key) => key in saved).map((key) => [key, saved[key]]));
  } catch { return {}; }
}

export function SettingsProvider({ children }) {
  const { user } = useAuth();
  const owner = user?.profile && !user?.mustChangePassword && !user?.mfaRequired ? user.id : null;
  return <AccountSettings key={owner || "guest"} owner={owner}>{children}</AccountSettings>;
}

function AccountSettings({ owner, children }) {
  const { notify } = useToast();
  const [settings, setSettings] = useState(() => ({ ...DEFAULT_SETTINGS, ...loadDevice() }));
  const t = useCallback((key) => STRINGS[settings.uiLanguage]?.[key] ?? STRINGS.en[key] ?? key, [settings.uiLanguage]);
  const currentTranslation = useRef(t);
  currentTranslation.current = t;
  const [consents, setConsents] = useState({});
  const [sentenceConsentService, setSentenceConsentService] = useState(DEV_MOCKS ? "sentence" : null);
  const [speechProvider, setSpeechProvider] = useState(null);
  const queue = useRef(Promise.resolve());
  const active = useRef(true);

  useEffect(() => {
    active.current = true;
    let current = true;
    if (owner && !DEV_MOCKS) {
      const hydration = request("/users/me/settings").then((data) => {
        if (current) {
          setSettings((old) => ({ ...old, ...data.settings }));
          setConsents(data.consents);
          setSentenceConsentService(data.sentenceConsentService);
          setSpeechProvider(data.speechProvider);
        }
      }).catch((err) => { if (current) notify(currentTranslation.current(err.message), "error"); });
      queue.current = hydration;
    }
    return () => { current = false; active.current = false; };
  }, [owner, notify]);

  useEffect(() => {
    const keys = DEV_MOCKS ? Object.keys(DEFAULT_SETTINGS) : [...DEVICE_KEYS, "uiLanguage"];
    try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(keys.map((key) => [key, settings[key]])))); }
    catch { /* browser storage unavailable */ }
    const root = document.documentElement;
    root.lang = settings.uiLanguage === "ur" ? "ur" : "en";
    root.dir = settings.uiLanguage === "ur" ? "rtl" : "ltr";
    root.style.setProperty("--font-scale", String(settings.fontScale));
    root.classList.toggle("high-contrast", settings.highContrast);
    root.classList.toggle("reduced-motion", settings.reducedMotion);
  }, [settings]);

  const update = useCallback((patch) => {
    if (!owner || DEV_MOCKS) {
      setSettings((old) => ({ ...old, ...patch }));
      return Promise.resolve(true);
    }
    const local = Object.fromEntries(Object.entries(patch).filter(([key]) => DEVICE_KEYS.includes(key)));
    const remote = Object.fromEntries(Object.entries(patch).filter(([key]) => !DEVICE_KEYS.includes(key)));
    setSettings((old) => ({ ...old, ...local }));
    if (!Object.keys(remote).length) return Promise.resolve(true);
    const pending = queue.current.then(async () => {
      if (!active.current) return;
      const result = await request("/users/me/settings", { method: "PATCH", body: remote });
      if (active.current) setSettings((old) => ({ ...old, ...result.settings }));
      return true;
    });
    queue.current = pending.catch((err) => { if (active.current) notify(currentTranslation.current(err.message), "error"); return false; });
    return queue.current;
  }, [owner, notify]);

  const setConsent = useCallback((service, allowed) => {
    const pending = queue.current.then(async () => {
      if (!active.current) return;
      if (!DEV_MOCKS) await request(`/users/me/consents/${service}`, { method: "PUT", body: { allowed } });
      if (active.current) setConsents((current) => ({ ...current, [service]: allowed }));
    });
    queue.current = pending.catch(() => {});
    return pending;
  }, []);
  const reset = useCallback(() => update(DEFAULT_SETTINGS), [update]);
  const value = useMemo(() => ({ settings, consents, sentenceConsentService, speechProvider, setConsent, update, reset, t, isRtl: settings.uiLanguage === "ur" }),
    [settings, consents, sentenceConsentService, speechProvider, setConsent, update, reset, t]);
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error("useSettings must be used inside SettingsProvider");
  return ctx;
}

