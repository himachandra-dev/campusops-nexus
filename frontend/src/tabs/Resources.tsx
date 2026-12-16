import { useState } from "react";
import { CalendarDays, Package, Users, Wrench } from "lucide-react";
import { describeError, post, put } from "../api";
import { DAY_NAMES, hasPerm } from "../types";
import type { Ctx } from "../types";
import { fmtDate, rupee } from "../format";

export default function Resources({ ctx, view = "inventory" }: { ctx: Ctx; view?: "staff" | "inventory" }) {
  const { data, me, refresh, onError, onNotice } = ctx;
  const canStaff = hasPerm(me, "manage_staff");
  const canRooms = hasPerm(me, "manage_rooms");
  const [roomImpact, setRoomImpact] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);

  const toggleStaff = async (id: number, next: boolean, name: string) => {
    setBusy(true); onError("");
    try {
      const res = await put(`/staff/${id}/availability`, { available: next, reason: next ? "Back on duty" : "Marked unavailable from resources panel" });
      if (res.unchanged) onNotice(`${name} is already marked ${next ? "available" : "unavailable"}.`);
      else if (next) onNotice(`${name} is available again.`);
      else if (res.reassigned?.length) onNotice(`${name} marked unavailable. Reassigned: ` + res.reassigned.map((r: any) => `#${r.incident_id} → ${r.to || "unassigned queue"}`).join("; "));
      else onNotice(`${name} marked unavailable. No active incidents to reassign.`);
      await refresh();
    } catch (err) { onError(describeError(err)); } finally { setBusy(false); }
  };

  const toggleRoom = async (code: string, next: boolean) => {
    setBusy(true); onError("");
    try {
      const res = await post(`/rooms/${code}/availability`, { available: next, reason: next ? "Returned to service" : "Taken out of service from resources panel" });
      setRoomImpact(res.unchanged ? null : res);
      onNotice(res.unchanged ? `Room ${code} was already ${next ? "available" : "unavailable"}.` : `Room ${code} marked ${next ? "available" : "out of service"}.`);
      await refresh();
    } catch (err) { onError(describeError(err)); } finally { setBusy(false); }
  };

  if (view === "staff") {
    return (
      <section>
        <div className="section-heading">
          <div>
            <h2>Staff &amp; technician capacity</h2>
            <p>Skills, shift, availability and live workload drive assignment. Marking a technician unavailable automatically reassigns their active incidents to the next qualified person or returns them to the queue.</p>
          </div>
          <span className="badge">{data.staff.filter((s) => s.available).length} of {data.staff.length} available</span>
        </div>

        <div className="resource-grid">
          <div className="panel">
            <div className="panel-title"><div className="panel-icon blue"><Users size={18} /></div><div><h3>Technician roster</h3><p>Live workload is the count of active assigned incidents.</p></div></div>
            {data.staff.map((s) => (
              <div className="staff-row" key={s.id}>
                <div className="avatar small">{s.name.split(" ").map((x) => x[0]).join("")}</div>
                <div className="staff-info">
                  <b>{s.name}</b>
                  <small>{s.skills} · shift {s.shift_start}:00–{s.shift_end}:00{s.on_shift ? " (on shift now)" : " (off shift now)"}</small>
                  <div className="capacity"><span style={{ width: `${Math.min(100, (s.workload / Math.max(1, s.max_jobs)) * 100)}%` }} /></div>
                </div>
                <div className="staff-meta">
                  <span className={s.available ? "available" : "unavailable"}>{s.available ? "Available" : "Unavailable"}</span>
                  <small>{s.workload} of {s.max_jobs} jobs</small>
                  {canStaff && (
                    <button className="small-action" disabled={busy} onClick={() => toggleStaff(s.id, !s.available, s.name)}>
                      {s.available ? "Mark unavailable" : "Mark available"}
                    </button>
                  )}
                </div>
              </div>
            ))}
            {!data.staff.length && <p className="empty-inline">Staff data is not visible for the {me.role} role.</p>}
            {!canStaff && !!data.staff.length && <p className="empty-inline">Only managers, facilities administrators and system administrators can change availability.</p>}
          </div>

          <div className="panel">
            <div className="panel-title"><div className="panel-icon purple"><Wrench size={18} /></div><div><h3>Maintenance history</h3><p>Past repairs used to detect recurring incidents. New entries are written automatically when an incident is resolved.</p></div></div>
            {data.history.length ? (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>ROOM</th><th>CATEGORY</th><th>ISSUE</th><th>ACTION</th><th>COST</th><th>DATE</th></tr></thead>
                  <tbody>
                    {data.history.map((h) => (
                      <tr key={h.id}><td><b>{h.room_code}</b></td><td>{h.category}</td><td>{h.description}</td><td>{h.action}</td><td>{rupee(h.cost)}</td><td>{fmtDate(h.resolved_at)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="empty-inline">Maintenance history is not visible for the {me.role} role.</p>}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section>
      <div className="section-heading">
        <div>
          <h2>Inventory &amp; campus facilities</h2>
          <p>Stock, room status and the equipment register are persisted and enforced by the backend. Zero stock blocks work and opens a purchase approval.</p>
        </div>
        <span className="badge">{data.inventory.filter((p) => p.quantity <= p.reorder_level).length} low-stock items</span>
      </div>

      <div className="resource-grid">
        <div className="panel">
          <div className="panel-title"><div className="panel-icon orange"><Package size={18} /></div><div><h3>Parts inventory</h3><p>Reservations decrement stock atomically; zero stock blocks work.</p></div></div>
          {data.inventory.map((p) => (
            <div className="stock-row" key={p.id}>
              <div><b>{p.name}</b><small>{p.sku} · reorder at {p.reorder_level} · unit cost {rupee(p.unit_cost)}</small></div>
              <div className={`stock-count ${p.quantity <= p.reorder_level ? "low" : ""}`}>{p.quantity}<small>in stock</small></div>
            </div>
          ))}
          {!data.inventory.length && <p className="empty-inline">Inventory is not visible for the {me.role} role.</p>}
        </div>

        <div className="panel">
          <div className="panel-title"><div className="panel-icon green"><CalendarDays size={18} /></div><div><h3>Room status register</h3><p>Critical incidents take rooms out of service automatically; resolving restores them.</p></div></div>
          <div className="room-grid">
            {data.rooms.map((r) => {
              const classes = data.classes.filter((c) => c.room_code === r.code);
              return (
                <div className="room-card" key={r.id}>
                  <div><b>{r.code}</b><span className={r.available ? "room-open" : "room-closed"}>{r.available ? "Available" : "Out of service"}</span></div>
                  <small>{r.building} · Floor {r.floor} · {r.kind} · Capacity {r.capacity}</small>
                  <p>{r.equipment}</p>
                  {classes.length > 0 && <small>{classes.map((c) => `${c.course_code} ${DAY_NAMES[c.day_of_week]} ${c.start_time}`).join(" · ")}</small>}
                  {canRooms && (
                    <button className="small-action" disabled={busy} onClick={() => toggleRoom(r.code, !r.available)}>
                      {r.available ? "Take out of service" : "Return to service"}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          {roomImpact && !roomImpact.unchanged && (
            <div className="conflict-box">
              <b><CalendarDays size={15} /> Impact for room {roomImpact.room?.code}</b>
              {roomImpact.affected_classes?.length ? (
                <ul className="plain-list">
                  {roomImpact.affected_classes.map((c: any) => (
                    <li key={c.id}>{c.course_code} {c.course_name} · {c.faculty} · {DAY_NAMES[c.day_of_week]} {c.start_time}–{c.end_time}{c.session_type === "exam" ? " · EXAM" : ""}</li>
                  ))}
                </ul>
              ) : <p className="empty-inline">No scheduled sessions affected.</p>}
              {!!roomImpact.alternative_rooms?.length && (
                <p className="empty-inline">Alternative rooms with enough capacity: {roomImpact.alternative_rooms.map((a: any) => `${a.code} (cap ${a.capacity})`).join(", ")}</p>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
