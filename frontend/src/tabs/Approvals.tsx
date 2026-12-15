import { ShieldCheck } from "lucide-react";
import { post } from "../api";
import { hasPerm } from "../types";
import type { Approval, Ctx } from "../types";
import { fmt, rupee, statusClass } from "../format";

const permissionFor = (kind: string): string =>
  kind === "Purchase" ? "approve_purchase" : kind === "Repair" ? "approve_repair" : "approve_override";

export default function Approvals({ ctx, onOpenIncident }: { ctx: Ctx; onOpenIncident: (id: number) => void }) {
  const { data, me, run } = ctx;
  const pending = data.approvals.filter((a) => a.status === "Pending");

  const decide = (a: Approval, decision: "Approved" | "Rejected") =>
    run(() => post(`/approvals/${a.id}`, { decision, note: `${decision} from approval queue` }),
      decision === "Approved" ? `Approval #${a.id} approved and executed.` : `Approval #${a.id} rejected.`);

  return (
    <section>
      <div className="section-heading">
        <div>
          <h2>Approval queue</h2>
          <p>Purchases, costly repairs and overrides. Separation of duties and permissions are enforced by the API, and constraints are revalidated before execution.</p>
        </div>
        <span className="pending-pill">{pending.length} pending</span>
      </div>

      {data.scope !== "all" && <div className="panel empty-inline">Approvals are visible to managers, facilities administrators, procurement approvers and system administrators.</div>}

      <div className="approval-list">
        {data.approvals.map((a) => {
          const isOwn = a.requested_by === me.username;
          const allowed = hasPerm(me, permissionFor(a.kind));
          const isPending = a.status === "Pending";
          const myStaff = data.staff.find((s) => s.username === me.username);
          const linked = a.incident_id != null ? data.incidents.find((i) => i.id === a.incident_id) : null;
          const canOpen = !!(linked && (data.scope === "all" || (me.role === "Technician" && myStaff && linked.assigned_to === myStaff.id)));
          return (
            <div className="panel approval-card" key={a.id}>
              <div className="approval-icon"><ShieldCheck size={20} /></div>
              <div className="approval-content">
                <div className="approval-top">
                  <span className="eyebrow">{a.kind.toUpperCase()} APPROVAL · #{a.id}</span>
                  <span className={statusClass(a.status)}>{a.status}</span>
                </div>
                <h3>{a.reason}</h3>
                <p>
                  Requested by <b>{a.requested_by}</b> · {a.incident_id ? `Incident #${a.incident_id}` : "Campus booking"}
                  {canOpen && linked && <> · <button className="link-btn" onClick={() => onOpenIncident(linked.id)}>open incident</button></>}
                </p>
                <p className="empty-inline">Requested {fmt(a.created_at)}{a.decided_by ? ` · decided by ${a.decided_by} (${fmt(a.decided_at)})` : ""}{a.note ? ` · note: ${a.note}` : ""}</p>
                <div className="approval-bottom">
                  <b>{rupee(a.amount)}</b>
                  <div>
                    {isPending && (
                      <>
                        <button className="secondary-btn" disabled={!allowed || isOwn} title={isOwn ? "Separation of duties: requester cannot decide their own request" : !allowed ? `Role ${me.role} cannot decide ${a.kind} approvals` : ""}
                          onClick={() => decide(a, "Rejected")}>Reject</button>
                        <button className="primary-btn" disabled={!allowed || isOwn} title={isOwn ? "Separation of duties: requester cannot decide their own request" : !allowed ? `Role ${me.role} cannot decide ${a.kind} approvals` : ""}
                          onClick={() => decide(a, "Approved")}>Approve request</button>
                      </>
                    )}
                    {isPending && isOwn && <small className="warning-text">Awaiting another approver (separation of duties).</small>}
                    {isPending && !isOwn && !allowed && <small className="warning-text">Your role cannot decide {a.kind.toLowerCase()} approvals.</small>}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {!data.approvals.length && <div className="panel empty-inline">No approvals are waiting.</div>}
    </section>
  );
}
