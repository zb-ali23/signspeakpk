import RecordCell from "../../components/RecordCell.jsx";
﻿import { useEffect, useState } from "react";
import { Users, ScrollText } from "lucide-react";
import Modal from "../../components/Modal.jsx";
import { Alert, EmptyState, ErrorMessage, PageLoader } from "../../components/Feedback.jsx";
import { PasswordInput, TextInput } from "../../components/FormControls.jsx";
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
  deactivate: ["Deactivate account", "This account will be signed out. Its data stays available for account restoration or deletion."],
  restore: ["Restore deactivated account", "The account will be restored. Any separate suspension will still apply."],
  delete: ["Permanently delete account", "The account and its stored application data will be permanently removed. Administrative audit records are retained."],
};

function Pager({ offset, total, onChange, label }) {
  const { settings, t } = useSettings();
  const count = new Intl.NumberFormat(settings.uiLanguage);
  return <div className="row" role="group" aria-label={label}>
    <button className="btn btn-secondary btn-sm" disabled={offset === 0} onClick={() => onChange(offset - PAGE_SIZE)}>{t("previous")}</button>
    <small role="status"><bdi>{count.format(total ? offset + 1 : 0)}–{count.format(Math.min(total, offset + PAGE_SIZE))} / {count.format(total)}</bdi></small>
    <button className="btn btn-secondary btn-sm" disabled={offset + PAGE_SIZE >= total} onClick={() => onChange(offset + PAGE_SIZE)}>{t("next")}</button>
  </div>;
}

function Overview({ data }) {
  const { settings, t } = useSettings();
  const formatCount = new Intl.NumberFormat(settings.uiLanguage);
  return <section className="card stack">
    <div className="card-head"><h2>{t("Overview")}</h2></div>
    <dl className="admin-metrics">
      {Object.entries({ Registered: data.users.total, Active: data.users.active, Suspended: data.users.suspended,
        Deactivated: data.users.deactivated ?? 0,
        "Active administrators": data.users.admins }).map(([label, value]) =>
        <div key={label}><dt className="label">{t(label)}</dt><dd>{formatCount.format(value)}</dd></div>)}
    </dl>
    <div className="row">
      <span className="badge badge-gray">API: {t(data.health.api)}</span>
      <span className="badge badge-gray">{t("Database")}: {t(data.health.database)}</span>
    </div>
    <details className="provider-details">
      <summary>{t("Service configuration")}</summary>
    <dl className="provider-list">
      {Object.entries({
        Recognition: data.modules.recognition, "Sentence provider": data.modules.sentences,
        "Speech provider": data.modules.speech, "Released avatar clips": data.modules.avatar,
        "Google sign-in": data.modules.google, "Recovery email": data.modules.recoveryEmail,
      }).map(([key, value]) => <div key={key}><dt className="label">{t(key)}</dt><dd style={{ margin: 0 }}>{typeof value === "number" ? formatCount.format(value) : value ? t(value) : t("Unknown")}</dd></div>)}
    </dl>
    <small className="muted">{t("Service setup shown below. External availability is checked when a service is used.")}</small>
    </details>
  </section>;
}

export default function Accounts() {
  const { settings, t } = useSettings();
  const { user: me, logout } = useAuth();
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
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(null);
  const [password, setPassword] = useState("");
  const [confirmEmail, setConfirmEmail] = useState("");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const reload = () => setRefresh(value => value + 1);

  useEffect(() => {
    let active = true;
    setError(null);
    setLoading(true);
    Promise.all([adminService.overview(), adminService.listUsers(filters), adminService.auditLog(auditFilters)])
      .then(([stats, accounts, log]) => {
        if (!active) return;
        setOverview(stats);
        setUsers(accounts);
        setAudit(log);
      }).catch(err => { if (active) setError(err); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [filters, auditFilters, refresh]);

  function open(action, user, role) {
    setPending({ action, user, role });
    setPassword("");
    setConfirmEmail("");
    setActionError("");
  }

  function close() {
    if (busy) return;
    setPending(null);
    setPassword("");
    setConfirmEmail("");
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
      else if (action === "deactivate" || action === "restore") await adminService.setDeactivated(user.id, action === "deactivate", proof);
      else if (action === "delete") await adminService.deleteAccount(user.id, confirmEmail, proof);
      else if (action === "revoke") await adminService.revokeSessions(user.id, proof);
      else await adminService.issueResetLink(user.id, proof);
      if (user.id === me.id && action !== "reset") {
        await logout();
        return;
      }
      setPending(null);
      setConfirmEmail("");
      notify(t(action === "reset" ? "Password reset email sent." : action === "delete" ? "Account deleted." : "Account updated."), "success");
      if (action === "delete" && users.items.length === 1 && filters.offset > 0) {
        setFilters(previous => ({ ...previous, offset: previous.offset - PAGE_SIZE }));
      } else reload();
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
  const date = (value) => value ? formatDateTime(value, settings.uiLanguage) : t("Unknown");
  const available = Boolean(me?.hasPassword);

  return <div className="stack" style={{ gap: 20 }}>
    <div className="page-head"><div><h1>{t("accounts")}</h1><p>{t("Manage account access, recovery and administrative history.")}</p></div></div>
    {!available && <Alert type="info">{t("Changes require an administrator account with a password.")}</Alert>}
    {loading && overview && <small role="status">{t("loading")}</small>}
    {error && <ErrorMessage error={error} onRetry={reload} title={t("Accounts could not be loaded")} />}
    {!overview ? loading && <PageLoader /> : <>
        <Overview data={overview} />
        <section className="card stack">
          <div className="card-head"><h2 className="row"><Users size={20} />{t("Users")}</h2></div>
          <form className="row filter-bar admin-filters" onSubmit={event => { event.preventDefault(); changeFilter("q", who.trim()); }}>
            <label className="filter-query">{t("Search users")} <input className="input" value={who} maxLength={100} onChange={e => setWho(e.target.value)} /></label>
            <button className="btn btn-secondary">{t("Search")}</button>
            <label>{t("Role")} <select className="select" value={filters.role ?? ""} onChange={e => changeFilter("role", e.target.value)}>
              <option value="">{t("All roles")}</option><option value="user">{t("User")}</option><option value="admin">{t("Administrator")}</option>
            </select></label>
            <label>{t("Status")} <select className="select" value={filters.status ?? ""} onChange={e => changeFilter("status", e.target.value)}>
              <option value="">{t("All statuses")}</option><option value="active">{t("Active")}</option><option value="suspended">{t("Suspended")}</option>
              <option value="deactivated">{t("Deactivated")}</option>
            </select></label>
          </form>
          {!users.items.length ? <EmptyState icon={Users} title={t("No users found")} /> : <div className="table-wrap record-wrap admin-users" tabIndex={0} role="region" aria-label={t("Users")}>
            <table className="table record-table" role="table">
              <thead role="rowgroup"><tr role="row">{["Account", "Role", "Status", "Registered", "Last login", "Actions"].map(label =>
                <th role="columnheader" key={label} scope="col">{t(label)}</th>)}</tr></thead>
              <tbody role="rowgroup">{users.items.map(user => <tr role="row" key={user.id}>
                <RecordCell label={t("Account")} className="record-wide admin-user-account">
                  <strong><bdi>{user.name}</bdi></strong>{user.id === me.id && <small className="muted"> · {t("You")}</small>}
                  <small className="muted admin-email"><bdi>{user.email}</bdi></small>
                </RecordCell>
                <RecordCell label={t("Role")} className="record-wide"><select className="select" aria-label={`${t("Role")}: ${user.email}`} value={user.role} disabled={!available}
                  onChange={e => open("role", user, e.target.value)}>
                  <option value="user">{t("User")}</option><option value="admin">{t("Administrator")}</option>
                </select></RecordCell>
                <RecordCell label={t("Status")}><span className={"badge badge-" + (user.deactivated || user.suspended ? "red" : user.mustChangePassword ? "amber" : "green")}>
                  {t(user.deactivated ? "Deactivated" : user.suspended ? "Suspended" : user.mustChangePassword ? "Recovery required" : "Active")}
                </span></RecordCell>
                <RecordCell label={t("Registered")} className="admin-user-date">{date(user.createdAt)}</RecordCell><RecordCell label={t("Last login")} className="admin-user-date">{date(user.lastLoginAt)}</RecordCell>
                <RecordCell label={t("Actions")} className="record-wide"><div className="row admin-user-actions">
                  {user.deactivated ? <>
                    <button className="btn btn-secondary btn-sm" disabled={!available} onClick={() => open("restore", user)}>{t("Restore account")}</button>
                    <button className="btn btn-danger btn-sm" disabled={!available} onClick={() => open("delete", user)}>{t("Permanently delete")}</button>
                  </> : <><button className="btn btn-secondary btn-sm" disabled={!available}
                    onClick={() => open(user.suspended ? "reactivate" : "suspend", user)}>{t(user.suspended ? "Reactivate" : "Suspend")}</button>
                  <button className="btn btn-secondary btn-sm" disabled={!available} onClick={() => open("revoke", user)}>{t("Revoke sessions")}</button>
                  <button className="btn btn-secondary btn-sm" disabled={!available} onClick={() => open("deactivate", user)}>{t("Deactivate")}</button>
                  <button className="btn btn-secondary btn-sm" disabled={!available || !user.hasPassword || user.suspended || overview.modules.recoveryEmail !== "configured"}
                    onClick={() => open("reset", user)}>{t("Send reset link")}</button>
                  </>}
                </div></RecordCell>
              </tr>)}</tbody>
            </table>
          </div>}
          <Pager label={t("Account pages")} offset={filters.offset} total={users.total} onChange={offset => setFilters(old => ({ ...old, offset }))} />
        </section>
        <section className="card stack">
          <div className="card-head"><h2 className="row"><ScrollText size={20} />{t("Audit log")}</h2></div>
          <form className="row filter-bar admin-filters" onSubmit={event => { event.preventDefault(); setAuditFilters({ q: auditQuery.trim(), offset: 0 }); }}>
            <label className="filter-query">{t("Search audit log")} <input className="input" maxLength={100} value={auditQuery} onChange={e => setAuditQuery(e.target.value)} /></label>
            <button className="btn btn-secondary">{t("Search audit")}</button>
          </form>
          {!audit.items.length ? <EmptyState icon={ScrollText} title={t("No administrative actions recorded yet.")} /> : <div className="table-wrap record-wrap admin-audit" tabIndex={0} role="region" aria-label={t("Audit log")}>
            <table className="table record-table" role="table">
              <thead role="rowgroup"><tr role="row">{["Time", "Administrator", "Action", "Target", "Result"].map(label =>
                <th role="columnheader" key={label} scope="col">{t(label)}</th>)}</tr></thead>
              <tbody role="rowgroup">{audit.items.map(entry => <tr role="row" key={entry.id}>
                <RecordCell label={t("Time")}>{date(entry.time)}</RecordCell><RecordCell label={t("Administrator")}><bdi>{entry.actor}</bdi></RecordCell><RecordCell label={t("Action")}>{t(entry.action === "revoke_sessions" ? "sessions revoked" : entry.action)}</RecordCell>
                <RecordCell label={t("Target")} className="record-wide"><bdi>{entry.target}</bdi></RecordCell><RecordCell label={t("Result")}>{t(entry.result === "ok" || entry.result === "success" ? "Succeeded" : entry.result === "failed" ? "Failed" : entry.result === "alert" ? "Security alert" : entry.result)}
                  {entry.integrity === "legacy" && <small className="muted"> · {t("Unsigned legacy record")}</small>}
                </RecordCell>
              </tr>)}</tbody>
            </table>
          </div>}
          <Pager label={t("Audit pages")} offset={auditFilters.offset} total={audit.total}
            onChange={offset => setAuditFilters(old => ({ ...old, offset }))} />
        </section>
      </>}
    <Modal open={Boolean(pending)} title={pending ? t(ACTIONS[pending.action][0]) : ""} onClose={close}>
      {pending && <form className="stack" onSubmit={submit}>
        <p><bdi>{pending.user.email}</bdi>{pending.role ? ` · ${t(pending.role === "admin" ? "Administrator" : "User")}` : ""}</p>
        <p>{t(ACTIONS[pending.action][1])}</p>
        {pending.action === "role" && pending.role === "admin" && <p>{t("Promotion requires an active, completed account with a password and two-factor authentication.")}</p>}
        {actionError && <Alert type="error">{actionError}</Alert>}
        <PasswordInput label={t("Current administrator password")} autoComplete="current-password" required
          value={password} onChange={e => setPassword(e.target.value)} />
        {pending.action === "delete" && <TextInput label={t("Confirm account email")} autoComplete="off" dir="ltr"
          maxLength={254} required value={confirmEmail} onChange={e => setConfirmEmail(e.target.value)} />}
        <div className="row">
          <button type="button" className="btn btn-secondary" onClick={close} disabled={busy}>{t("cancel")}</button>
          <button className={pending.action === "delete" ? "btn btn-danger" : "btn btn-primary"}
            disabled={busy || !password || (pending.action === "delete" && !confirmEmail.trim())}>
            {t(busy ? "loading" : "Confirm")}
          </button>
        </div>
      </form>}
    </Modal>
  </div>;
}
