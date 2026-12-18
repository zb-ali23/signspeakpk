import { useEffect, useState } from "react";
import { Users, ScrollText } from "lucide-react";
import Modal from "../../components/Modal.jsx";
import { Alert, EmptyState, ErrorMessage, PageLoader } from "../../components/Feedback.jsx";
import { PasswordInput } from "../../components/FormControls.jsx";
import { useSettings } from "../../contexts/SettingsContext.jsx";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { useToast } from "../../contexts/ToastContext.jsx";
import { adminService } from "../../services/adminService.js";
import { formatDateTime } from "../../utils/format.js";

const PAGE_SIZE = 25;
const ACTIONS = {
  role: ["Change account role", "Existing sessions will end."],
  suspend: ["Suspend account", "This account will be signed out and will be unable to sign in."],
  reactivate: ["Reactivate account", "This account will be able to sign in again."],
  revoke: ["Revoke sessions", "This signs out every session for the account."],
  reset: ["Send password reset link", "A single-use link will be emailed to the registered address and will expire after 30 minutes."],
};

function Pager({ offset, total, onChange, label }) {
  return <div className="row" aria-label={label}>
    <button className="btn btn-secondary btn-sm" disabled={offset === 0} onClick={() => onChange(offset - PAGE_SIZE)}>Previous</button>
    <small>{total ? offset + 1 : 0}–{Math.min(total, offset + PAGE_SIZE)} of {total}</small>
    <button className="btn btn-secondary btn-sm" disabled={offset + PAGE_SIZE >= total} onClick={() => onChange(offset + PAGE_SIZE)}>Next</button>
  </div>;
}

function Overview({ data }) {
  return <section className="card stack">
    <div className="card-head"><h2>Overview</h2></div>
    <div className="row">
      {Object.entries({ Registered: data.users.total, Active: data.users.active, Suspended: data.users.suspended,
        "Active administrators": data.users.admins }).map(([label, value]) =>
        <span className="badge badge-blue" key={label}>{label} {value}</span>)}
    </div>
    <div className="row">
      <span className="badge badge-green">API {data.health.api}</span>
      <span className="badge badge-green">Database {data.health.database}</span>
    </div>
    <dl className="row">
      {Object.entries({
        Recognition: data.modules.recognition, "Sentence provider": data.modules.sentences,
        "Speech provider": data.modules.speech, "Released avatar clips": data.modules.avatar,
        "Google sign-in": data.modules.google, "Recovery email": data.modules.recoveryEmail,
      }).map(([key, value]) => <div key={key}><dt className="label">{key}</dt><dd style={{ margin: 0 }}>{value}</dd></div>)}
    </dl>
    <small className="muted">Provider configuration is shown here. External provider uptime is not probed.</small>
  </section>;
}

export default function Accounts() {
  const { settings, t } = useSettings();
  const { user: me } = useAuth();
  const { notify } = useToast();
  const [overview, setOverview] = useState(null);
  const [users, setUsers] = useState({ items: [], total: 0 });
  const [audit, setAudit] = useState({ items: [], total: 0 });
  const [filters, setFilters] = useState({ q: "", offset: 0 });
  const [auditFilters, setAuditFilters] = useState({ q: "", offset: 0 });
  const [who, setWho] = useState("");
  const [auditQuery, setAuditQuery] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState(null);
  const [pending, setPending] = useState(null);
  const [password, setPassword] = useState("");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const reload = () => setRefresh(value => value + 1);

  useEffect(() => {
    let active = true;
    setError(null);
    Promise.all([adminService.overview(), adminService.listUsers(filters), adminService.auditLog(auditFilters)])
      .then(([stats, accounts, log]) => {
        if (!active) return;
        setOverview(stats);
        setUsers(accounts);
        setAudit(log);
      }).catch(err => { if (active) setError(err); });
    return () => { active = false; };
  }, [filters, auditFilters, refresh]);

  function open(action, user, role) {
    setPending({ action, user, role });
    setPassword("");
    setActionError("");
  }

  function close() {
    if (busy) return;
    setPending(null);
    setPassword("");
    setActionError("");
  }

  async function submit(event) {
    event.preventDefault();
    if (busy || !password) return;
    const { action, user, role } = pending;
    const proof = { adminPassword: password, confirm: true };
    setPassword("");
    setActionError("");
    setBusy(true);
    try {
      if (action === "role") await adminService.setRole(user.id, role, proof);
      else if (action === "suspend" || action === "reactivate") await adminService.setSuspended(user.id, action === "suspend", proof);
      else if (action === "revoke") await adminService.revokeSessions(user.id, proof);
      else await adminService.issueResetLink(user.id, proof);
      if (user.id === me.id && action !== "reset") {
        window.location.assign("/login");
        return;
      }
      setPending(null);
      notify(action === "reset" ? "Password reset email sent." : "Account updated.", "success");
      reload();
    } catch (err) {
      setActionError(t(err.message));
    } finally {
      setBusy(false);
    }
  }

  const changeFilter = (key, value) => setFilters(current => {
    const next = { ...current, offset: 0 };
    if (value) next[key] = value;
    else delete next[key];
    return next;
  });
  const date = (value) => value ? formatDateTime(value, settings.uiLanguage) : "Unknown";
  const available = Boolean(me?.hasPassword);

  return <div className="stack" style={{ gap: 20 }}>
    <div className="page-head"><div><h1>{t("accounts")}</h1><p>Manage account access, recovery and administrative history.</p></div></div>
    {!available && <Alert type="info">Changes require an administrator account with a password.</Alert>}
    {error ? <ErrorMessage error={error} onRetry={reload} title={t("Accounts could not be loaded")} /> :
      !overview ? <PageLoader /> : <>
        <Overview data={overview} />
        <section className="card stack">
          <div className="card-head"><h2 className="row"><Users size={20} />{t("Users")}</h2></div>
          <form className="row" onSubmit={event => { event.preventDefault(); changeFilter("q", who.trim()); }}>
            <label>Search users <input className="input" value={who} maxLength={100} onChange={e => setWho(e.target.value)} /></label>
            <button className="btn btn-secondary">Search</button>
            <label>Role <select className="select" value={filters.role ?? ""} onChange={e => changeFilter("role", e.target.value)}>
              <option value="">All roles</option><option value="user">User</option><option value="admin">Administrator</option>
            </select></label>
            <label>Status <select className="select" value={filters.status ?? ""} onChange={e => changeFilter("status", e.target.value)}>
              <option value="">All statuses</option><option value="active">Active</option><option value="suspended">Suspended</option>
            </select></label>
          </form>
          {!users.items.length ? <EmptyState icon={Users} title={t("No users found")} /> : <div className="table-wrap">
            <table className="table">
              <thead><tr>{["Name", "Email", "Role", "Status", "Registered", "Last login", "Actions"].map(label =>
                <th key={label} scope="col">{t(label)}</th>)}</tr></thead>
              <tbody>{users.items.map(user => <tr key={user.id}>
                <td>{user.name}{user.id === me.id && <small> ({t("You")})</small>}</td>
                <td className="ltr">{user.email}</td>
                <td><select className="select" aria-label={`Role for ${user.email}`} value={user.role} disabled={!available}
                  onChange={e => open("role", user, e.target.value)}>
                  <option value="user">User</option><option value="admin">Administrator</option>
                </select></td>
                <td>{user.suspended ? "Suspended" : user.mustChangePassword ? "Recovery required" : "Active"}</td>
                <td>{date(user.createdAt)}</td><td>{date(user.lastLoginAt)}</td>
                <td><div className="row">
                  <button className="btn btn-secondary btn-sm" disabled={!available}
                    onClick={() => open(user.suspended ? "reactivate" : "suspend", user)}>{user.suspended ? "Reactivate" : "Suspend"}</button>
                  <button className="btn btn-secondary btn-sm" disabled={!available} onClick={() => open("revoke", user)}>Revoke sessions</button>
                  <button className="btn btn-secondary btn-sm" disabled={!available || !user.hasPassword || user.suspended || overview.modules.recoveryEmail !== "configured"}
                    onClick={() => open("reset", user)}>Send reset link</button>
                </div></td>
              </tr>)}</tbody>
            </table>
          </div>}
          <Pager label="Account pages" offset={filters.offset} total={users.total} onChange={offset => setFilters(old => ({ ...old, offset }))} />
        </section>
        <section className="card stack">
          <div className="card-head"><h2 className="row"><ScrollText size={20} />{t("Audit log")}</h2></div>
          <form className="row" onSubmit={event => { event.preventDefault(); setAuditFilters({ q: auditQuery.trim(), offset: 0 }); }}>
            <label>Search audit log <input className="input" maxLength={100} value={auditQuery} onChange={e => setAuditQuery(e.target.value)} /></label>
            <button className="btn btn-secondary">Search audit</button>
          </form>
          {!audit.items.length ? <p>{t("No administrative actions recorded yet.")}</p> : <div className="table-wrap">
            <table className="table">
              <thead><tr>{["Time", "Administrator", "Action", "Target", "Result"].map(label =>
                <th key={label} scope="col">{t(label)}</th>)}</tr></thead>
              <tbody>{audit.items.map(entry => <tr key={entry.id}>
                <td>{date(entry.time)}</td><td>{entry.actor}</td><td>{t(entry.action)}</td>
                <td>{entry.target}</td><td>{t(entry.result)}</td>
              </tr>)}</tbody>
            </table>
          </div>}
          <Pager label="Audit pages" offset={auditFilters.offset} total={audit.total}
            onChange={offset => setAuditFilters(old => ({ ...old, offset }))} />
        </section>
      </>}
    <Modal open={Boolean(pending)} title={pending ? ACTIONS[pending.action][0] : ""} onClose={close}>
      {pending && <form className="stack" onSubmit={submit}>
        <p><bdi>{pending.user.email}</bdi>{pending.role ? ` · ${pending.role}` : ""}</p>
        <p>{ACTIONS[pending.action][1]}</p>
        {actionError && <Alert type="error">{actionError}</Alert>}
        <PasswordInput label="Current administrator password" autoComplete="current-password" required
          value={password} onChange={e => setPassword(e.target.value)} />
        <div className="row">
          <button type="button" className="btn btn-secondary" onClick={close} disabled={busy}>{t("cancel")}</button>
          <button className="btn btn-primary" disabled={busy || !password}>Confirm</button>
        </div>
      </form>}
    </Modal>
  </div>;
}
