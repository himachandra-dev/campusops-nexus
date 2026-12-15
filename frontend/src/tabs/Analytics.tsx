import { useEffect, useState } from "react";
import { BarChart3, Clock, ShieldCheck, TriangleAlert } from "lucide-react";
import type { Ctx } from "../types";
import { rupee } from "../format";
import { usePrefersReducedMotion } from "../motion";

function Donut({ value, label, caption, tone }: { value: number | null; label: string; caption: string; tone: "ember" | "gold" | "indigo" }) {
  const reduced = usePrefersReducedMotion();
  const [ready, setReady] = useState(false);
  const pct = value == null ? 0 : Math.max(0, Math.min(100, value));
  const radius = 46;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - pct / 100);
  useEffect(() => {
    if (reduced) { setReady(true); return; }
    const id = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(id);
  }, [reduced]);
  return (
    <div className={`donut-card tone-${tone}`}>
      <div className="donut" role="img" aria-label={`${label}: ${value == null ? "not available" : `${pct}%`}`}>
        <svg viewBox="0 0 120 120" aria-hidden="true">
          <circle className="donut-track" cx="60" cy="60" r={radius} />
          <circle
            className="donut-value"
            cx="60" cy="60" r={radius}
            strokeDasharray={circumference}
            strokeDashoffset={ready ? offset : circumference}
            style={{ transition: reduced ? "none" : "stroke-dashoffset 1.1s cubic-bezier(.22,.61,.36,1)" }}
          />
        </svg>
        <div className="donut-center"><b>{value == null ? "—" : `${pct}%`}</b></div>
      </div>
      <div className="donut-meta"><b>{label}</b><small>{caption}</small></div>
    </div>
  );
}

export default function Analytics({ ctx }: { ctx: Ctx }) {
  const { data, me } = ctx;
  const a = data.analytics;

  if (a.scoped) {
    return (
      <section>
        <div className="section-heading">
          <div><h2>Analytics</h2><p>Campus-wide analytics are available to managers, facilities administrators, procurement approvers and system administrators.</p></div>
        </div>
        <div className="metric-grid">
          <div className="metric-card"><span className="metric-label">Your visible requests</span><div className="metric-value">{a.total}</div><small>{a.open} open · {a.resolved} resolved</small></div>
          <div className="metric-card"><span className="metric-label">Resolution rate</span><div className="metric-value">{a.resolution_rate}%</div><small>{a.resolved} of {a.total}</small></div>
          <div className="metric-card"><span className="metric-label">SLA overdue</span><div className="metric-value">{a.sla_overdue}</div><small>Past due time</small></div>
          <div className="metric-card"><span className="metric-label">Escalated</span><div className="metric-value">{a.escalated}</div><small>Escalation notifications sent</small></div>
        </div>
        <div className="panel empty-inline">Signed in as {me.role}. Campus-wide SLA compliance, stock shortages, staff utilisation and recurring incidents are hidden for this role.</div>
      </section>
    );
  }

  const categories = Object.entries(a.category_counts || {});
  const maxCat = Math.max(1, ...categories.map(([, n]) => n));
  const compliance = a.sla.compliance_pct;
  return (
    <section>
      <div className="section-heading">
        <div><h2>Operations analytics</h2><p>Computed live from the persistent database. SLA compliance counts resolved incidents closed on or before their SLA due time.</p></div>
      </div>

      <div className="metric-grid analytics-grid">
        <div className="metric-card"><span className="metric-label">Open requests</span><div className="metric-value">{a.open}</div><small>of {a.total} total incidents</small></div>
        <div className="metric-card"><span className="metric-label">Resolution rate</span><div className="metric-value">{a.resolution_rate}%</div><small>{a.resolved} resolved</small></div>
        <div className="metric-card"><span className="metric-label">SLA compliance</span><div className="metric-value">{compliance == null ? "—" : `${compliance}%`}</div><small>{compliance == null ? "No resolved incidents yet" : `${a.sla.resolved_on_time} of ${a.sla.resolved_total} on time`}</small></div>
        <div className="metric-card"><span className="metric-label">Avg resolution time</span><div className="metric-value">{a.avg_resolution_hours == null ? "—" : `${a.avg_resolution_hours}h`}</div><small>Resolved incidents</small></div>
        <div className="metric-card"><span className="metric-label">SLA overdue</span><div className="metric-value">{a.sla.overdue}</div><small>{a.escalated} escalated</small></div>
        <div className="metric-card"><span className="metric-label">Shortages</span><div className="metric-value">{a.low_stock}</div><small>{a.out_of_stock} out of stock</small></div>
        <div className="metric-card"><span className="metric-label">Staff utilisation</span><div className="metric-value">{a.staff_utilisation}%</div><small>{a.staff_available} of {a.staff_total} available</small></div>
        <div className="metric-card"><span className="metric-label">Repair spend</span><div className="metric-value">{rupee(a.repair_spend)}</div><small>Approved repairs</small></div>
      </div>

      <div className="panel signal-board">
        <div className="panel-head"><div><h3>Signal board</h3><p>Three live ratios from the current dataset</p></div><ShieldCheck size={18} className="muted" /></div>
        <div className="donut-grid">
          <Donut value={a.resolution_rate} label="Resolution rate" caption={`${a.resolved} resolved of ${a.total} incidents`} tone="ember" />
          <Donut value={compliance} label="SLA compliance" caption={compliance == null ? "No resolved incidents yet" : `${a.sla.resolved_on_time} of ${a.sla.resolved_total} on time`} tone="indigo" />
          <Donut value={a.staff_utilisation} label="Staff utilisation" caption={`${a.staff_available} of ${a.staff_total} available`} tone="gold" />
        </div>
        <div className="signal-facts">
          <span><b>{a.open}</b> open now</span>
          <span><b>{a.sla.overdue}</b> SLA overdue</span>
          <span><b>{a.out_of_stock}</b> out of stock</span>
          <span><b>{rupee(a.repair_spend)}</b> repair spend</span>
          <span><Clock size={14} /> avg resolution {a.avg_resolution_hours == null ? "—" : `${a.avg_resolution_hours}h`}</span>
        </div>
      </div>

      <div className="two-col">
        <div className="panel">
          <div className="panel-head"><div><h3>Recurring incidents</h3><p>Locations with repeat faults (incidents + maintenance history)</p></div><BarChart3 size={18} className="muted" /></div>
          {a.recurring.length ? (
            <div className="table-wrap">
              <table>
                <thead><tr><th>LOCATION</th><th>CATEGORY</th><th>OCCURRENCES</th></tr></thead>
                <tbody>
                  {a.recurring.map((r) => (
                    <tr key={`${r.location}-${r.category}`}><td><b>{r.location}</b></td><td>{r.category}</td><td><span className={`priority ${r.count >= 3 ? "high" : "medium"}`}>{r.count}×</span></td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <p className="empty-inline">No recurring location/category pairs yet.</p>}
        </div>

        <div className="panel">
          <div className="panel-head"><div><h3>Shortages</h3><p>Items at or below reorder level</p></div><TriangleAlert size={18} className="muted" /></div>
          {a.shortages.length ? a.shortages.map((s) => (
            <div className="inventory-mini" key={s.sku}>
              <div><b>{s.name}</b><small>{s.sku} · reorder at {s.reorder_level}</small></div>
              <span className={s.quantity <= 0 ? "stock-alert" : "stock-good"}>{s.quantity} units</span>
            </div>
          )) : <p className="empty-inline">No shortages.</p>}
        </div>
      </div>

      <div className="two-col">
        <div className="panel">
          <div className="panel-head"><div><h3>Incidents by category</h3><p>All incidents in the database</p></div></div>
          {categories.length ? categories.map(([name, n]) => (
            <div className="bar-row" key={name}>
              <span>{name}</span>
              <div className="bar-track"><i style={{ width: `${(n / maxCat) * 100}%` }} /></div>
              <b>{n}</b>
            </div>
          )) : <p className="empty-inline">No incidents yet.</p>}
        </div>
        <div className="panel">
          <div className="panel-head"><div><h3>Intake channels</h3><p>Where incidents came from</p></div></div>
          {Object.entries(a.source_counts || {}).map(([name, n]) => (
            <div className="inventory-mini" key={name}><div><b>{name}</b></div><span className="stock-good">{n}</span></div>
          ))}
          {!Object.keys(a.source_counts || {}).length && <p className="empty-inline">No incidents yet.</p>}
          <p className="empty-inline">SLA window: {a.sla.compliance_window}. Thresholds: Critical 1h · High 4h · Medium 24h · Low 72h.</p>
        </div>
      </div>
    </section>
  );
}
