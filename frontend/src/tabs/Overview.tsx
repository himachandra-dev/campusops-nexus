import type { CSSProperties } from "react";
import { Activity, AlertTriangle, ArrowUpRight, CalendarDays, CheckCircle2, ClipboardList, Package, ShieldCheck } from "lucide-react";
import type { Ctx } from "../types";
import { rupee, statusClass } from "../format";
import { CountUp } from "../motion";

function MetricValue({ value }: { value: number | string }) {
  if (typeof value === "number") return <CountUp value={value} />;
  const match = /^(\d+(?:\.\d+)?)(.*)$/.exec(String(value).trim());
  if (match) return <><CountUp value={Number(match[1])} />{match[2]}</>;
  return <>{value}</>;
}

export default function Overview({ ctx, onOpenIncident, onNavigate }: { ctx: Ctx; onOpenIncident: (id: number) => void; onNavigate: (tab: string) => void }) {
  const { data } = ctx;
  const a = data.analytics;
  const openCount = data.incidents.filter((i) => !["Resolved", "Closed", "Cancelled"].includes(i.status)).length;
  const scoped = data.scope !== "all";
  const cards = [
    { label: scoped ? "My open requests" : "Open requests", value: openCount, change: scoped ? "Visible to your role" : "Across all departments", icon: ClipboardList, tone: "purple" },
    { label: scoped ? "My overdue requests" : "SLA overdue", value: a.sla_overdue, change: "Requires escalation", icon: AlertTriangle, tone: "red" },
    { label: "Resolution rate", value: `${a.resolution_rate}%`, change: `${a.resolved} resolved of ${a.total}`, icon: CheckCircle2, tone: "green" },
    { label: scoped ? "Escalated" : "Low-stock items", value: scoped ? a.escalated : a.low_stock, change: scoped ? "Past SLA due time" : "Reorder threshold reached", icon: Package, tone: "orange" },
  ];
  const health = Math.max(0, 100 - a.sla_overdue * 12 - a.low_stock * 7);
  const pendingApprovals = data.approvals.filter((x) => x.status === "Pending");

  return (
    <section>
      <div className="welcome-row">
        <div>
          <div className="eyebrow">{data.role.toUpperCase()} · OPERATIONS SNAPSHOT</div>
          <h2>Good day, {ctx.me.name.split(" ")[0]} <span>✦</span></h2>
          <p>{scoped ? "Here is the status of the requests visible to your role." : "Here is what needs attention across your campus today."}</p>
        </div>
        <div className="date-chip"><CalendarDays size={16} /> Live operations</div>
      </div>

      <div className="metric-grid">
        {cards.map((c) => (
          <div className="metric-card" key={c.label}>
            <div className={`metric-icon ${c.tone}`}><c.icon size={19} /></div>
            <span className="metric-label">{c.label}</span>
            <div className="metric-value"><MetricValue value={c.value as number | string} /></div>
            <small>{c.change}</small>
          </div>
        ))}
      </div>

      <div className="overview-grid">
        <div className="panel incidents-panel">
          <div className="panel-head">
            <div><h3>Priority incidents</h3><p>High-impact items ranked for action</p></div>
            <button className="text-action" onClick={() => onNavigate("Incidents")}>View all <ArrowUpRight size={14} /></button>
          </div>
          {data.incidents.slice(0, 5).map((i) => (
            <button className="priority-row" key={i.id} onClick={() => onOpenIncident(i.id)}>
              <div className={`priority-mark ${i.urgency.toLowerCase()}`} />
              <div className="priority-copy">
                <b>{i.title}</b>
                <small>#{i.id} · {i.location || "Unspecified"} · {i.category}{i.escalated ? " · ESCALATED" : ""}</small>
              </div>
              <span className={`priority ${i.urgency.toLowerCase()}`}>{i.urgency}</span>
              <span className={statusClass(i.status)}>{i.status}</span>
            </button>
          ))}
          {!data.incidents.length && <p className="empty-inline">No incidents yet. Use “New request” to report an issue.</p>}
        </div>

        <div className="panel health-panel">
          <div className="panel-head">
            <div><h3>Campus pulse</h3><p>{scoped ? "Status of your visible requests" : "Live service health indicators"}</p></div>
            <Activity size={18} className="muted" />
          </div>
          <div className="health-score">
            <div className="health-ring" style={{ "--ring-pct": `${scoped ? Math.max(0, 100 - a.sla_overdue * 15) : health}` } as CSSProperties}><div><b><CountUp value={scoped ? Math.max(0, 100 - a.sla_overdue * 15) : health} /></b><small>/ 100</small></div></div>
            <div><b>Operational readiness</b><p>{scoped ? "Based on your request SLAs" : "Based on SLA, inventory and workload signals"}</p></div>
          </div>
          {!scoped && (
            <>
              <div className="health-item"><span><span className="health-dot green-dot" /> Staff workload</span><b>{a.staff_utilisation}%</b></div>
              <div className="mini-progress"><span style={{ width: `${Math.min(100, a.staff_utilisation)}%` }} /></div>
              <div className="health-item"><span><span className="health-dot orange-dot" /> Inventory alerts</span><b>{a.low_stock} items</b></div>
              <div className="mini-progress orange-progress"><span style={{ width: `${Math.min(100, a.low_stock * 25)}%` }} /></div>
            </>
          )}
          <div className="health-item"><span><span className="health-dot red-dot" /> SLA risk</span><b>{a.sla_overdue} overdue</b></div>
          <div className="health-item"><span><span className="health-dot orange-dot" /> Escalations sent</span><b>{a.escalated}</b></div>
        </div>
      </div>

      <div className="bottom-grid">
        <div className="panel">
          <div className="panel-head">
            <div><h3>Inventory watch</h3><p>Items near or below reorder level</p></div>
            {!scoped && <button className="text-action" onClick={() => onNavigate("Resources")}>Inventory <ArrowUpRight size={14} /></button>}
          </div>
          {scoped && <p className="empty-inline">Inventory data is not available for the {data.role} role.</p>}
          {!scoped && data.inventory.slice(0, 4).map((p) => (
            <div className="inventory-mini" key={p.id}>
              <div className="mini-box"><Package size={16} /></div>
              <div><b>{p.name}</b><small>{p.sku}</small></div>
              <span className={p.quantity <= p.reorder_level ? "stock-alert" : "stock-good"}>{p.quantity} units</span>
            </div>
          ))}
        </div>

        <div className="panel">
          <div className="panel-head">
            <div><h3>Approval queue</h3><p>Items awaiting a decision</p></div>
            {!scoped && <button className="text-action" onClick={() => onNavigate("Approvals")}>Review <ArrowUpRight size={14} /></button>}
          </div>
          {scoped && <p className="empty-inline">Approvals are handled by managers, facilities administrators and approvers.</p>}
          {!scoped && pendingApprovals.slice(0, 3).map((p) => (
            <div className="approval-mini" key={p.id}>
              <div className="approval-mini-icon"><ShieldCheck size={16} /></div>
              <div><b>{p.kind} request · #{p.id}</b><small>{p.reason}</small></div>
              <b>{rupee(p.amount)}</b>
            </div>
          ))}
          {!scoped && !pendingApprovals.length && <p className="empty-inline">All caught up.</p>}
        </div>
      </div>
    </section>
  );
}
