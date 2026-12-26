import { useEffect, useState } from "react";
import { DEV_MOCKS } from "../config/api.js";
import { request } from "../services/http.js";
import { Alert } from "./Feedback.jsx";
import { PasswordInput } from "./FormControls.jsx";
import { useSettings } from "../contexts/SettingsContext.jsx";
import googleButton from "../assets/google-signin.svg";
import { googleAuthorizationUrl, googleRegisteredOrigin } from "../utils/navigation.js";

export default function GoogleSignIn({ link = false, linked = false, separator = "Or use email" }) {
  const { t } = useSettings();
  const [configuration, setConfiguration] = useState(null);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const status = new URLSearchParams(window.location.search).get("google");
  const origin = googleRegisteredOrigin(configuration?.origin);
  const available = Boolean(configuration?.available && origin);
  const differentOrigin = Boolean(origin && origin !== window.location.origin);

  useEffect(() => {
    if (!DEV_MOCKS) request("/auth/google/status").then(setConfiguration).catch(() => {});
  }, []);

  async function start(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await request(link ? "/auth/google/link" : "/auth/google/start", {
        method: "POST", body: link ? { password } : undefined,
      });
      const target = googleAuthorizationUrl(result.url, origin);
      if (!target) throw new Error("googleFailed");
      window.location.assign(target);
    } catch (err) {
      setError(t(err.message));
      setBusy(false);
    } finally {
      setPassword("");
    }
  }

  if (!available && !status) return null;
  return (
    <section className="stack auth-method">
      {status && <Alert type={status === "linked" && linked ? "success" : "error"}>{t(
        status === "linked" && linked ? "googleLinked" : status === "collision" ? "googleCollision" : "googleFailed"
      )}</Alert>}
      {error && <Alert type="error">{error}</Alert>}
      {available && !linked && differentOrigin && (
        <Alert type="info">
          {t("googleWrongOrigin")}{" "}
          <a href={origin + (link ? "/app/profile" : "/login")}>{t("googleOpenRegisteredAddress")}</a>
        </Alert>
      )}
      {available && !linked && !differentOrigin && (link ? (
        <form className="card stack" onSubmit={start}>
          <h2>{t("googleLink")}</h2>
          <PasswordInput label={t("password")} value={password} onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password" required />
          <button className="btn btn-secondary" disabled={busy || !password}>{t("googleLink")}</button>
        </form>
      ) : (
        <>
          <button type="button" className="google-signin" onClick={start} disabled={busy} aria-busy={busy}>
            <span className="google-signin-mark" aria-hidden="true"><img src={googleButton} alt="" /></span>
            <span>{t("googleSignIn")}</span>
          </button>
          <div className="method-separator">{t(separator)}</div>
        </>
      ))}
    </section>
  );
}

