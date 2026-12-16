import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, RefreshCw, Settings, ShieldCheck, Timer, UserCog } from "lucide-react";
import { api, describeError, patch, post } from "../api";
import { hasPerm } from "../types";
import type { Ctx, Me } from "../types";
import { fmt } from "../format";

interface AdminUser {
  id: number;
  username: string;
  role: string;
  name: string;
  email?: string | null;
  created_at?: string;
}

const ROLES = [
  "Student / Faculty",
  "Technician",
  "Manager",
  "Facilities Admin",
  "Procurement Approver",
  "System Admin",
];

export default function Administration({ ctx }: { ctx: Ctx }) {
  const { data, me, refresh, run, onError, onNotice } = ctx;
  const canManageUsers = hasPerm(me, "manage_users");
  const canRunSla = hasPerm(me, "run_sla");
  const canAdmin = data.scope === "all";
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [busyUser, setBusyUser] = useState<string | null>(null);
  const [slaBusy, setSlaBusy] = useState(false);
  const [summary, setSummary] = useState<{ roles: { name: string; authority: string }[] } | null>(null);

  const loadUsers = async () => {
    if (!canManageUsers) return;
    setLoadingUsers(true);
    try { setUsers(await api<AdminUser[]>("/admin/users")); }
    catch (err) { onError(describeError(err)); }
    finally { setLoadingUsers(false); }
  };

  useEffect(() => {
    loadUsers();
    api<{ roles: { name: string; authority: string }[] }>("/public/summary").then(setSummary).catch(() => { /* optional */ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const changeRole = async (user: AdminUser, role: string) => {
    if (role === user.role) return;
    setBusyUser(user.username);
    const res = await run(() => patch<AdminUser>(`/admin/users/${user.username}`, { role }), `Role for ${user.username} updated to ${role}. Their existing sessions were revoked.`);
    if (res) setUsers((prev) => prev.map((u) => (u.username === user.username ? res : u)));
    setBusyUser(null);
  };

  const runSla = async () => {
    setSlaBusy(true);
    const res = await run(() => post("/sla/run", {}), "SLA escalation check completed.");
    if (res) onNotice(`SLA escalation check completed. ${res.count} incident${res.count === 1 ? "" : "s"} escalated.`);
    setSlaBusy(false);
  };

  const permissionList: Me["permissions"] = me.permissions;
  const sessionRows = [
    { label: "Signed in as", value: `${me.name} (${me.username})` },
    { label: "Role", value: me.role },
    { label: "Authority", value: me.authority },
    { label: "Data scope", value: data.scope === "all" ? "Campus-wide" : data.scope === "assigned" ? "Assigned work" : "My requests" },
    { label: "Generated", value: fmt(data.generated_at) },
  ];

  return (
    <section>
      <div className="section-heading">
        <div>
          <h2>Administration &amp; settings</h2>
          <p>Role management, SLA operations and workspace configuration. Role changes are enforced by the backend and revoke the affected user's sessions.</p>
        </div>
        <span className="badge"><ShieldCheck size={12} /> {me.authority}</span>
      </div>

      <div className="admin-grid">
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div className="panel">
            <div className="panel-head">
              <div><h3>User &amp; role management</h3><p>Assign campus roles. Higher privileges are only available to System Administrators.</p></div>
              {canManageUsers && (
                <button className="small-action" onClick={loadUsers} disabled={loadingUsers}><RefreshCw size={13} className={loadingUsers ? "spin" : ""} /> Refresh</button>
              )}
            </div>
            {!canManageUsers && (
              <p className="empty-inline">Only System Administrators can list accounts and change roles. Your role ({me.role}) can still view the settings on this page.</p>
            )}
            {canManageUsers && (
              <>
                {users.map((u) => {
                  const self = u.username === me.username;
                  return (
                    <div className="user-row" key={u.id}>
                      <div className="avatar small">{u.name.split(" ").map((x) => x[0]).join("").slice(0, 2)}</div>
                      <div>
                        <b>{u.name} {self && <span className="badge">you</span>}</b>
                        <small>@{u.username}{u.created_at ? ` · joined ${fmt(u.created_at)}` : ""}</small>
                      </div>
                      <small className="muted">{u.email || "No email on file"}</small>
                      <select
                        aria-label={`Role for ${u.username}`}
                        value={u.role}
                        disabled={self || busyUser === u.username}
                        onChange={(e) => changeRole(u, e.target.value)}
                        title={self ? "You cannot change your own System Administrator role." : "Change role"}
                      >
                        {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                        {!ROLES.includes(u.role) && <option value={u.role}>{u.role}</option>}
                      </select>
                    </div>
                  );
                })}
                {!users.length && !loadingUsers && <p className="empty-inline">No accounts returned by the API.</p>}
              </>
            )}
          </div>

          <div className="panel">
            <div className="panel-title"><div className="panel-icon orange"><Timer size={18} /></div><div><h3>SLA escalation job</h3><p>Runs the idempotent escalation check: overdue incidents are flagged once and the manager and facilities desk are notified.</p></div></div>
            {canRunSla ? (
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}>
                <button className="secondary-btn" onClick={runSla} disabled={slaBusy}><Timer size={15} /> {slaBusy ? "Running…" : "Run SLA escalation check"}</button>
                <small className="muted">The same job also runs automatically on backend startup and dashboard reads.</small>
              </div>
            ) : (
              <p className="empty-inline">Your role cannot trigger the SLA job. It still runs automatically on the server.</p>
            )}
          </div>

          <div className="panel">
            <div className="panel-title"><div className="panel-icon purple"><UserCog size={18} /></div><div><h3>Role authority matrix</h3><p>Loaded live from the backend summary endpoint.</p></div></div>
            {summary ? summary.roles.map((r) => (
              <div className="session-row" key={r.name}>
                <b style={{ fontFamily: "var(--font-display)", fontSize: 18, fontWeight: 500 }}>{r.name}</b>
                <span style={{ textAlign: "right", maxWidth: "62%" }}>{r.authority}</span>
              </div>
            )) : <p className="empty-inline">Loading role authority from the API…</p>}
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <div className="panel session-card">
            <div className="panel-title"><div className="panel-icon blue"><ShieldCheck size={18} /></div><div><h3>Current session</h3><p>From the live backend identity endpoint.</p></div></div>
            {sessionRows.map((r) => (
              <div className="session-row" key={r.label}><span>{r.label}</span><b>{r.value}</b></div>
            ))}
          </div>

          <div className="panel">
            <div className="panel-title"><div className="panel-icon green"><CheckCircle2 size={18} /></div><div><h3>Permissions granted</h3><p>Enforced on the server for every API route.</p></div></div>
            <div className="tag-row">
              {permissionList.length ? permissionList.map((p) => <span key={p}>{p === "*" ? "all permissions" : p.replace(/_/g, " ")}</span>) : <span>none</span>}
            </div>
          </div>

          <div className="panel">
            <div className="panel-title"><div className="panel-icon orange"><Settings size={18} /></div><div><h3>Integration status</h3><p>Reported by the backend from environment configuration.</p></div></div>
            <div className="session-row"><span>Email delivery</span><b>{data.integrations.email === "resend" ? "Resend API" : "Outbox only"}</b></div>
            <div className="session-row"><span>Webhook delivery</span><b>{data.integrations.webhook === "configured" ? "Configured" : "Outbox only"}</b></div>
            <div className="session-row"><span>Persistence</span><b>SQLite</b></div>
            <p className="empty-inline">To enable real email or webhook delivery, set <span className="mono">RESEND_API_KEY</span>, <span className="mono">EMAIL_FROM</span> and <span className="mono">WEBHOOK_URL</span> in the backend environment and restart the server.</p>
          </div>

          <div className="panel">
            <div className="panel-title"><div className="panel-icon purple"><AlertTriangle size={18} /></div><div><h3>Deployment note</h3><p>Demo accounts included in the seeded dataset.</p></div></div>
            <p className="empty-inline">Change or remove the seeded demo accounts before any real deployment. Set <span className="mono">CAMPUSOPS_SECRET</span> and a strict <span className="mono">CORS_ORIGINS</span> list for production.</p>
            {canAdmin && <p className="empty-inline">Your role has campus-wide visibility.</p>}
          </div>
        </div>
      </div>
    </section>
  );
}
