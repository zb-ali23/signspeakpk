import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Alert, PageLoader } from "../components/Feedback.jsx";
import { PasswordInput } from "../components/FormControls.jsx";
import { useAuth } from "../contexts/AuthContext.jsx";
import { request } from "../services/http.js";

export default function ResetPassword() {
  const { loading } = useAuth();
  return loading ? <PageLoader /> : <ResetForm />;
}

function ResetForm() {
  const [token, setToken] = useState(() => window.location.hash.slice(1));
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [completed, setCompleted] = useState(false);

  useEffect(() => {
    window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
  }, []);

  async function submit(event) {
    event.preventDefault();
    setError("");
    if (password !== confirmation) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      await request("/auth/reset-password", { method: "POST", body: { token, newPassword: password } });
      setToken("");
      setPassword("");
      setConfirmation("");
      setCompleted(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return <div className="stack">
    <h2>Reset password</h2>
    {completed ? <Alert type="success">Password updated. Sign in with your new password.</Alert> :
      !/^[A-Za-z0-9_-]{43}$/.test(token) ? <Alert type="error">Open the link from your password reset email.</Alert> :
        <form className="stack" onSubmit={submit}>
          <p>Use at least eight characters, including a letter and a number.</p>
          {error && <Alert type="error">{error}</Alert>}
          <PasswordInput label="New password" autoComplete="new-password" minLength={8} maxLength={128} required
            value={password} onChange={e => setPassword(e.target.value)} />
          <PasswordInput label="Confirm new password" autoComplete="new-password" minLength={8} maxLength={128} required
            value={confirmation} onChange={e => setConfirmation(e.target.value)} />
          <button className="btn btn-primary" disabled={busy}>Set new password</button>
        </form>}
    <Link to="/login">Back to sign in</Link>
  </div>;
}
