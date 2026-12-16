import { useMemo, useState } from "react";
import { AlertTriangle, CalendarDays } from "lucide-react";
import { ApiError, describeError, post } from "../api";
import { DAY_NAMES, hasPerm } from "../types";
import type { Ctx } from "../types";
import { fmt, statusClass, toLocalInput } from "../format";

interface ConflictDetail {
  message: string;
  conflict_type?: string;
  reasons?: string[];
  conflict?: any;
  affected_classes?: any[];
  alternatives?: { code: string; building: string; capacity: number; equipment: string; kind: string }[];
  override_allowed?: boolean;
}

export default function Bookings({ ctx }: { ctx: Ctx }) {
  const { data, me, refresh, onError, onNotice } = ctx;
  const canBook = hasPerm(me, "create_booking");
  const tomorrow = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    d.setHours(10, 0, 0, 0);
    return d;
  }, []);
  const [room, setRoom] = useState("A-102");
  const [title, setTitle] = useState("");
  const [start, setStart] = useState(toLocalInput(tomorrow));
  const [end, setEnd] = useState(toLocalInput(new Date(tomorrow.getTime() + 60 * 60 * 1000)));
  const [conflict, setConflict] = useState<ConflictDetail | null>(null);
  const [pending, setPending] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);

  const selectedRoom = data.rooms.find((r) => r.code === room);
  const roomClasses = data.classes.filter((c) => c.room_code === room).sort((a, b) => a.day_of_week - b.day_of_week || a.start_time.localeCompare(b.start_time));

  const submit = async (requestOverride: boolean) => {
    if (busy) return;
    setBusy(true);
    onError("");
    setConflict(null);
    setPending(null);
    try {
      const res = await post("/bookings", { room_code: room, title, start_at: start, end_at: end, request_override: requestOverride });
      if (res.override_required) {
        setPending(res.pending_approval);
        onNotice(`Room is unavailable or busy. Override approval #${res.pending_approval.id} is pending a manager decision.`);
      } else {
        onNotice(`Booking confirmed for ${res.booking.room_code} (${fmt(res.booking.start_at)} – ${fmt(res.booking.end_at)}). Confirmation notification queued/processed.`);
        setTitle("");
      }
      await refresh();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409 && err.detail && typeof err.detail === "object") {
        setConflict(err.detail as ConflictDetail);
        onError((err.detail as ConflictDetail).message || "Booking conflict");
      } else {
        onError(describeError(err));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <div className="section-heading">
        <div>
          <h2>Room scheduling</h2>
          <p>Double-bookings and clashes with scheduled classes are rejected on the server, with affected classes and free alternatives returned.</p>
        </div>
        <span className="badge"><CalendarDays size={12} /> {data.rooms.filter((r) => r.available).length} rooms available</span>
      </div>

      {canBook && (
        <div className="panel booking-panel">
          <div className="panel-title"><div className="panel-icon green"><CalendarDays size={18} /></div><div><h3>Request a room</h3><p>Conflicts with classes or other bookings return alternatives before anything is saved.</p></div></div>
          <div className="booking-form">
            <label>Room
              <select value={room} onChange={(e) => { setRoom(e.target.value); setConflict(null); setPending(null); }}>
                {data.rooms.map((r) => <option key={r.code} value={r.code}>{r.code} · {r.kind}{r.available ? "" : " (out of service)"}</option>)}
              </select>
            </label>
            <label>Purpose<input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Project review" /></label>
            <label>Start<input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} /></label>
            <label>End<input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} /></label>
            <button className="primary-btn" onClick={() => submit(false)} disabled={busy || !title.trim()}>{busy ? "Checking…" : "Check & book"}</button>
          </div>
          <p className="empty-inline">Selected: {selectedRoom ? `${selectedRoom.code} · ${selectedRoom.building} · floor ${selectedRoom.floor} · capacity ${selectedRoom.capacity} · ${selectedRoom.equipment}` : "—"}{selectedRoom && !selectedRoom.available ? " · OUT OF SERVICE" : ""}</p>

          {pending && (
            <div className="alert warning-box"><AlertTriangle size={16} /><span>Override approval #{pending.id} is pending. Track it in the Approvals tab.</span></div>
          )}

          {conflict && (
            <div className="conflict-box">
              <b><AlertTriangle size={15} /> {conflict.message}</b>
              {conflict.conflict && (
                <p className="empty-inline">Conflicting booking #{conflict.conflict.id}: “{conflict.conflict.title}” by {conflict.conflict.requester} ({fmt(conflict.conflict.start_at)} – {fmt(conflict.conflict.end_at)}).</p>
              )}
              {!!conflict.affected_classes?.length && (
                <>
                  <b>Affected classes</b>
                  <ul className="plain-list">
                    {conflict.affected_classes.map((c: any) => (
                      <li key={c.id}>{c.course_code} {c.course_name} · {c.faculty} · {DAY_NAMES[c.day_of_week]} {c.start_time}–{c.end_time}{c.session_type === "exam" ? " · EXAM" : ""}</li>
                    ))}
                  </ul>
                </>
              )}
              {!!conflict.alternatives?.length && (
                <>
                  <b>Free alternative rooms for this slot</b>
                  <div className="alt-list">
                    {conflict.alternatives.map((a) => (
                      <button key={a.code} className="alt-chip" onClick={() => { setRoom(a.code); setConflict(null); }}>
                        {a.code} · {a.building} · cap {a.capacity}
                      </button>
                    ))}
                  </div>
                </>
              )}
              {conflict.override_allowed && hasPerm(me, "request_override") && (
                <button className="secondary-btn" style={{ alignSelf: "flex-start" }} onClick={() => submit(true)} disabled={busy}>Request override approval</button>
              )}
              {!conflict.override_allowed && <p className="empty-inline">Overrides are not allowed when the slot clashes with a scheduled class or exam. Pick another time or room.</p>}
            </div>
          )}
        </div>
      )}
      {!canBook && <div className="alert warning-box"><AlertTriangle size={16} /><span>Your role ({me.role}) cannot create room bookings.</span></div>}

      <div className="two-col">
        <div className="panel">
          <div className="panel-title"><div className="panel-icon blue"><CalendarDays size={18} /></div><div><h3>Recent bookings</h3><p>Persistent bookings in the campus database.</p></div></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>ROOM</th><th>PURPOSE</th><th>REQUESTER</th><th>START</th><th>END</th><th>STATUS</th></tr></thead>
              <tbody>
                {data.bookings.map((b) => (
                  <tr key={b.id}><td><b>{b.room_code}</b></td><td>{b.title}</td><td>{b.requester}</td><td>{fmt(b.start_at)}</td><td>{fmt(b.end_at)}</td><td><span className={statusClass(b.status)}>{b.status}</span></td></tr>
                ))}
              </tbody>
            </table>
            {!data.bookings.length && <p className="empty-inline" style={{ padding: 14 }}>No bookings visible for your role.</p>}
          </div>
        </div>

        <div className="panel">
          <div className="panel-title"><div className="panel-icon purple"><CalendarDays size={18} /></div><div><h3>Weekly timetable · {room}</h3><p>Classes and exams that block bookings.</p></div></div>
          {roomClasses.map((c) => (
            <div className="timetable-row" key={c.id}>
              <b>{DAY_NAMES[c.day_of_week]} {c.start_time}–{c.end_time}</b>
              <div><span>{c.course_code} {c.course_name}</span><small>{c.faculty}{c.session_type === "exam" ? " · EXAM" : ""}</small></div>
              {c.session_type === "exam" && <span className="status blocked">Exam</span>}
            </div>
          ))}
          {!roomClasses.length && <p className="empty-inline">No scheduled classes for this room.</p>}
        </div>
      </div>
    </section>
  );
}
