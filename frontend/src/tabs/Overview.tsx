import { useMemo } from "react";
import type { CSSProperties } from "react";
import {
  Activity, AlertTriangle, ArrowUpRight, BarChart3, Bell, CalendarDays, CheckCircle2, ClipboardList,
  Landmark, Package, ShieldCheck, Sparkles, Users,
} from "lucide-react";
import type { Ctx } from "../types";
import { rupee, statusClass } from "../format";
import { CountUp } from "../motion";

function MetricValue({ value }: { value: number | string }) {
  if (typeof value === "number") return <CountUp value={value} />;
  const match = /^(\d+(?:\.\d+)?)(.*)$/.exec(String(value).trim());
  if (match) return <><CountUp value={Number(match[1])} />{match[2]}</>;
  return <>{value}</>;
}

/** Smooth sparkline built from the visible incident timestamps (real data only). */
function ActivitySpark({ dates, total }: { dates: string[]; total: number }) {
  const { line, area, points } = useMemo(() => {
    const w = 560, h = 110, pad = 8;
    const buckets = new Array(10).fill(0);
    const now = Date.now();
    const span = 7 * 24 * 3600 * 1000;
    dates.forEach((d) => {
      const t = new Date(d).getTime();
      if (Number.isNaN(t)) return;
      const idx = Math.min(9, Math.max(0, Math.floor(((t - (now - span)) / span) * 10)));
      buckets[idx] += 1;
    });
    let run = 0;
    const cum = buckets.map((b) => (run += b));
    const max = Math.max(1, total, cum[cum.length - 1]);
    const pts = cum.map((v, i) => [pad + (i / (cum.length - 1)) * (w - pad * 2), h - pad - (v / max) * (h - pad * 2)] as [number, number]);
    const linePath = pts.map((p, i) => `${i === 0 ? "M" : "L"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
    const areaPath = `${linePath} L${pts[pts.length - 1][0].toFixed(1)},${h} L${pts[0][0].toFixed(1)},${h} Z`;
    return { line: linePath, area: areaPath, points: pts };
  }, [dates, total]);
  return (
    <svg className="spark" viewBox="0 0 560 110" preserveAspectRatio="none" role="img" aria-label="Cumulative incidents over the last seven days">
      <defs>
        <linearGradient id="goldLine" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#8d2439" />
          <stop offset="0.55" stopColor="#c9a35e" />
          <stop offset="1" stopColor="#f4e2ba" />
        </linearGradient>
        <linearGradient id="goldArea" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#c9a35e" stopOpacity="0.35" />
          <stop offset="1" stopColor="#c9a35e" stopOpacity="0" />
        </linearGradient>
      </defs>
      {[0.25, 0.5, 0.75].map((f) => (
        <line key={f} x1="8" x2="552" y1={110 * f} y2={110 * f} stroke="rgba(244,236,220,0.07)" strokeDasharray="3 5" />
      ))}
      <path className="spark-area" d={area} />
      <path className="spark-line" d={line} />
      {points.map(([x, y], i) => (i === points.length - 1 ? <circle key={i} className="spark-dot" cx={x} cy={y} r="4" /> : null))}
    </svg>
  );
}

export default function Overview({ ctx, onOpenIncident, onNavigate }: { ctx: Ctx; onOpenIncident: (id: number) => void; onNavigate: (tab: string) => void }) {
  const { data, me } = ctx;
  const a = data.analytics;
  const openCount = data.incidents.filter((i) => !["Resolved", "Closed", "Cancelled"].includes(i.status)).length;
  const scoped = data.scope !== "all";
  const cards = [
    { label: scoped ? "My open requests" : "Open requests", value: openCount, change: scoped ? "Visible to your role" : `${a.total} total in the record`, icon: ClipboardList, tone: "purple" },
    { label: scoped ? "My overdue requests" : "SLA overdue", value: a.sla_overdue, change: scoped ? "Past due time" : `${a.escalated} escalated to managers`, icon: AlertTriangle, tone: "red" },
    { label: "Resolution rate", value: `${a.resolution_rate}%`, change: `${a.resolved} resolved of ${a.total}`, icon: CheckCircle2, tone: "green" },
    { label: scoped ? "Escalated" : "Low-stock items", value: scoped ? a.escalated : a.low_stock, change: scoped ? "Past SLA due time" : `${a.out_of_stock} out of stock now`, icon: Package, tone: "orange" },
  ];
  const health = Math.max(0, 100 - a.sla_overdue * 12 - a.low_stock * 7);
  const score = scoped ? Math.max(0, 100 - a.sla_overdue * 15) : health;
  const pendingApprovals = data.approvals.filter((x) => x.status === "Pending");
  const firstName = me.name.split(" ")[0];

  return (
    <section>
      <div className="dash-hero">
        <div>
          <span className="eyebrow">{data.role.toUpperCase()} · LIVE OPERATIONS SNAPSHOT</span>
          <h2>Good day, {firstName}. <em>The campus is in view.</em></h2>
          <p>{scoped ? "Here is the state of the requests visible to your role. Every number below is computed live from the database." : "Your command centre for incidents, staff, rooms, stock and approvals across Horizon Campus."}</p>
        </div>
        <div className="dash-hero-side">
          <div className="dash-hero-stat"><span>Open requests</span><b><CountUp value={openCount} /></b></div>
          <div className="dash-hero-stat"><span>Pending approvals</span><b><CountUp value={pendingApprovals.length} /></b></div>
          <div className="dash-hero-stat"><span>Rooms available</span><b>{data.rooms.filter((r) => r.available).length}<span style={{ fontSize: 13, color: "var(--muted)" }}> / {data.rooms.length}</span></b></div>
        </div>
      </div>

      <div className="metric-grid">
        {cards.map((c) => (
          <div className="metric-card" key={c.label}>
            <div className={`metric-icon ${c.tone}`}><c.icon size={18} /></div>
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
          {!data.incidents.length && <p className="empty-inline">No incidents yet. Use “New report” to report an issue.</p>}
        </div>

        <div className="panel health-panel">
          <div className="panel-head">
            <div><h3>Campus pulse</h3><p>{scoped ? "Status of your visible requests" : "Live service health indicators"}</p></div>
            <Activity size={18} className="muted" />
          </div>
          <div className="health-score">
            <div className="health-ring" style={{ "--ring-pct": `${score}` } as CSSProperties}><div><b><CountUp value={score} /></b><small>/ 100</small></div></div>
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

      <div className="three-col">
        <div className="panel trend-card">
          <div className="panel-head">
            <div><h3>Incident flow</h3><p>Cumulative reports, last seven days</p></div>
            <BarChart3 size={18} className="muted" />
          </div>
          <ActivitySpark dates={data.incidents.map((i) => i.created_at)} total={data.incidents.length} />
          <div className="spark-legend"><span>7 days ago</span><span>Now</span></div>
        </div>

        <div className="panel">
          <div className="panel-head">
            <div><h3>Command shortcuts</h3><p>Jump into the most used workspaces</p></div>
            <Sparkles size={18} className="muted" />
          </div>
          <div className="quick-links">
            <button className="quick-link" onClick={() => onNavigate("Intake")}><Sparkles size={16} /> AI issue intake</button>
            <button className="quick-link" onClick={() => onNavigate("3D Campus")}><Landmark size={16} /> 3D campus twin</button>
            <button className="quick-link" onClick={() => onNavigate("Bookings")}><CalendarDays size={16} /> Room booking</button>
            <button className="quick-link" onClick={() => onNavigate("Approvals")}><ShieldCheck size={16} /> Approvals</button>
            <button className="quick-link" onClick={() => onNavigate("Staff")}><Users size={16} /> Staff &amp; technicians</button>
            <button className="quick-link" onClick={() => onNavigate("Notifications")}><Bell size={16} /> Notifications</button>
          </div>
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

      <div className="bottom-grid">
        <div className="panel">
          <div className="panel-head">
            <div><h3>Inventory watch</h3><p>Items near or below reorder level</p></div>
            {!scoped && <button className="text-action" onClick={() => onNavigate("Inventory")}>Inventory <ArrowUpRight size={14} /></button>}
          </div>
          {scoped && <p className="empty-inline">Inventory data is not available for the {data.role} role.</p>}
          {!scoped && data.inventory.slice(0, 4).map((p) => (
            <div className="inventory-mini" key={p.id}>
              <div className="mini-box"><Package size={16} /></div>
              <div><b>{p.name}</b><small>{p.sku} · reorder at {p.reorder_level}</small></div>
              <span className={p.quantity <= p.reorder_level ? "stock-alert" : "stock-good"}>{p.quantity} units</span>
            </div>
          ))}
        </div>

        <div className="panel">
          <div className="panel-head">
            <div><h3>Staff on the floor</h3><p>Live technician workload and availability</p></div>
            <button className="text-action" onClick={() => onNavigate("Staff")}>Staff <ArrowUpRight size={14} /></button>
          </div>
          {data.staff.length ? data.staff.slice(0, 4).map((s) => (
            <div className="inventory-mini" key={s.id}>
              <div className="avatar small">{s.name.split(" ").map((x) => x[0]).join("")}</div>
              <div><b>{s.name}</b><small>{s.skills}</small></div>
              <span className={s.available ? "stock-good" : "stock-alert"}>{s.workload}/{s.max_jobs} · {s.available ? "available" : "away"}</span>
            </div>
          )) : <p className="empty-inline">Staff data is not visible for the {data.role} role.</p>}
        </div>
      </div>
    </section>
  );
}
