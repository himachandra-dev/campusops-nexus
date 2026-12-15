import { useEffect, useState } from "react";
import { AlertTriangle, CircleHelp, ClipboardList, Mail, MessageSquare, Plus, Send, Zap } from "lucide-react";
import { describeError, post, patch } from "../api";
import { DAY_NAMES, VALID_TRANSITIONS, hasPerm } from "../types";
import type { Ctx, Incident } from "../types";
import { fmt, rupee, statusClass } from "../format";

const newKey = (): string =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

type IntakeMode = "form" | "chat" | "email";

export default function Incidents({ ctx, selectedId, setSelectedId, openIntakeSignal = 0 }: { ctx: Ctx; selectedId: number | null; setSelectedId: (id: number | null) => void; openIntakeSignal?: number }) {
  const { data, me, refresh, onError, onNotice } = ctx;
  const canReport = hasPerm(me, "create_incident");
  const [showIntake, setShowIntake] = useState(false);
  const [mode, setMode] = useState<IntakeMode>("form");

  useEffect(() => {
    if (openIntakeSignal > 0 && hasPerm(me, "create_incident")) {
      setShowIntake(true);
      setMode("form");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openIntakeSignal]);

  // --- form intake
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<any | null>(null);
  const [eventKey, setEventKey] = useState(newKey());
  const [busy, setBusy] = useState(false);

  // --- chat intake
  const [chat, setChat] = useState<{ sessionId: number; messages: { id: number; role: string; content: string }[]; completed: boolean; incident?: Incident | null } | null>(null);
  const [chatInput, setChatInput] = useState("");

  // --- email intake
  const [emailSender, setEmailSender] = useState("");
  const [emailSubject, setEmailSubject] = useState("");
  const [emailBody, setEmailBody] = useState("");
  const [emailKey, setEmailKey] = useState(newKey());
  const [emailResult, setEmailResult] = useState<any | null>(null);

  const selected = selectedId != null ? data.incidents.find((i) => i.id === selectedId) || null : null;

  const submitForm = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    onError("");
    try {
      const p = await post("/intake/preview", { text });
      setPreview(p);
      if (p.missing?.length) {
        onError("Please add the missing details: " + p.missing.join("; "));
        return;
      }
      const result = await post("/incidents", { text, event_key: eventKey });
      const inc: Incident = result.incident;
      const parts = [`Incident #${inc.id} created (${inc.status})`];
      if (result.correlated_with) parts.push(`correlated with #${result.correlated_with}`);
      if (result.assigned_staff) parts.push(`assigned to ${result.assigned_staff}`);
      if (result.approval) parts.push(`purchase approval #${result.approval.id} requested`);
      const statuses = (result.notifications || []).map((n: any) => `${n.channel}:${n.status}`).join(", ");
      if (statuses) parts.push(`notifications ${statuses}`);
      onNotice(parts.join(" · ") + ".");
      setText("");
      setPreview(null);
      setEventKey(newKey());
      await refresh();
    } catch (err) {
      if (err && typeof err === "object" && "detail" in err) {
        const d = (err as any).detail;
        if (d?.missing) onError("Please add the missing details: " + d.missing.join("; "));
        else onError(describeError(err));
      } else onError(describeError(err));
      setPreview((err as any)?.detail?.preview ?? preview);
    } finally {
      setBusy(false);
    }
  };

  const startChat = async () => {
    setBusy(true);
    try {
      const res = await post("/chat/sessions", {});
      setChat({ sessionId: res.session.id, messages: res.messages, completed: false });
    } catch (err) {
      onError(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  const sendChat = async () => {
    if (!chat || !chatInput.trim() || busy) return;
    setBusy(true);
    try {
      const res = await post(`/chat/sessions/${chat.sessionId}/messages`, { text: chatInput });
      setChat({ sessionId: chat.sessionId, messages: res.messages, completed: res.completed, incident: res.incident });
      setChatInput("");
      if (res.completed) {
        setShowIntake(false);
        if (res.incident) onNotice(`Chat logged incident #${res.incident.id} (${res.incident.status}).`);
        await refresh();
      }
    } catch (err) {
      onError(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  const submitEmail = async () => {
    if (busy) return;
    setBusy(true);
    onError("");
    try {
      const res = await post("/integrations/inbound-email", { sender: emailSender, subject: emailSubject, body: emailBody, event_key: emailKey });
      setEmailResult(res);
      if (res.email.status === "processed") {
        onNotice(`Email processed → incident #${res.incident?.id} created.`);
        await refresh();
      } else {
        onError(`Email stored but needs clarification: ${res.missing?.join("; ")}`);
        await refresh();
      }
    } catch (err) {
      onError(describeError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <div className="section-heading">
        <div>
          <h2>Incident command center</h2>
          <p>Report issues by form, chat or simulated email. Extraction, correlation and routing are decided by the backend rules.</p>
        </div>
        {canReport && (
          <button className="primary-btn" onClick={() => { setShowIntake(!showIntake); setMode("form"); }}>
            <Plus size={16} /> Report issue
          </button>
        )}
      </div>

      {showIntake && canReport && (
        <div className="panel intake-panel">
          <div className="panel-title">
            <div className="panel-icon purple"><Zap size={18} /></div>
            <div><h3>Smart intake</h3><p>Describe the issue naturally. The rules engine extracts fields, flags missing details and links related reports.</p></div>
          </div>
          <div className="intake-modes" role="tablist" aria-label="Intake channel">
            <button className={`mode-btn ${mode === "form" ? "active" : ""}`} onClick={() => setMode("form")}><ClipboardList size={14} /> Form</button>
            <button className={`mode-btn ${mode === "chat" ? "active" : ""}`} onClick={() => setMode("chat")}><MessageSquare size={14} /> Chat</button>
            <button className={`mode-btn ${mode === "email" ? "active" : ""}`} onClick={() => setMode("email")}><Mail size={14} /> Simulated email</button>
          </div>

          {mode === "form" && (
            <>
              <textarea value={text} onChange={(e) => { setText(e.target.value); setPreview(null); }} placeholder="Example: Projector sparks and power failure in Block A Room 101 before tomorrow's exam" rows={3} />
              <div className="intake-footer">
                <span>Rule-based extraction · works without an AI key</span>
                <button className="primary-btn" onClick={submitForm} disabled={busy || !text.trim()}><Zap size={15} /> {busy ? "Analysing…" : "Analyse & create"}</button>
              </div>
              {preview && (
                <div className="extraction">
                  <b>Extracted fields</b>
                  <div className="tag-row">
                    <span>{preview.category}</span>
                    <span>{preview.location || "Location missing"}</span>
                    <span className={`urgency-${preview.urgency?.toLowerCase()}`}>{preview.urgency}</span>
                    {preview.asset && <span>{preview.asset}</span>}
                    {preview.required_part && <span>part: {preview.required_part}</span>}
                  </div>
                  <p>{preview.summary}</p>
                  {preview.missing?.length > 0 && <p className="warning-text">Missing: {preview.missing.join("; ")}</p>}
                  {preview.possible_duplicates?.length > 0 && <p className="warning-text">Possible related incidents: {preview.possible_duplicates.map((x: any) => `#${x.id}`).join(", ")}</p>}
                </div>
              )}
            </>
          )}

          {mode === "chat" && (
            <div className="chat-panel">
              {!chat ? (
                <>
                  <p className="empty-inline">The assistant asks follow-up questions when a location or description is missing, then creates the incident.</p>
                  <button className="primary-btn" onClick={startChat} disabled={busy}><MessageSquare size={15} /> Start chat intake</button>
                </>
              ) : (
                <>
                  <div className="chat-log" aria-live="polite">
                    {chat.messages.map((m) => (
                      <div key={m.id} className={`chat-msg ${m.role}`}><b>{m.role === "user" ? "You" : "Campus assistant"}</b><p>{m.content}</p></div>
                    ))}
                  </div>
                  {chat.completed ? (
                    <button className="secondary-btn" onClick={() => { setChat(null); setShowIntake(false); }}>Close chat</button>
                  ) : (
                    <div className="chat-input-row">
                      <input value={chatInput} onChange={(e) => setChatInput(e.target.value)} placeholder="Type your answer…" onKeyDown={(e) => { if (e.key === "Enter") sendChat(); }} aria-label="Chat message" />
                      <button className="primary-btn" onClick={sendChat} disabled={busy || !chatInput.trim()}><Send size={14} /> Send</button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {mode === "email" && (
            <div className="email-panel">
              <p className="empty-inline">Simulate a message arriving in the facilities inbox. It is stored in the email inbox table and passed through the same intake rules.</p>
              <div className="form-grid">
                <label className="detail-label">SENDER EMAIL<input value={emailSender} onChange={(e) => setEmailSender(e.target.value)} placeholder="hod.cse@campus.local" /></label>
                <label className="detail-label">SUBJECT<input value={emailSubject} onChange={(e) => setEmailSubject(e.target.value)} placeholder="Power failure in A-101" /></label>
              </div>
              <label className="detail-label">BODY<textarea value={emailBody} onChange={(e) => setEmailBody(e.target.value)} rows={3} placeholder="Sparks from the projector and power failure in A-101 before the exam." /></label>
              <div className="intake-footer">
                <span>Deduplicated by event key</span>
                <button className="primary-btn" onClick={submitEmail} disabled={busy || !emailSender.trim() || (!emailSubject.trim() && !emailBody.trim())}><Mail size={15} /> {busy ? "Receiving…" : "Send to inbox"}</button>
              </div>
              {emailResult && (
                <div className="extraction">
                  <b>Inbox result</b>
                  <p>{emailResult.email.status === "processed" ? `Created incident #${emailResult.incident?.id}` : emailResult.email.message}</p>
                  {emailResult.idempotent_replay && <p className="warning-text">Duplicate event key: existing email and incident returned.</p>}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <div className="filters-row">
        <span>{data.incidents.length} visible record{data.incidents.length === 1 ? "" : "s"}</span>
        <span className="live-label"><span className="pulse" /> Live database · scope: {data.scope}</span>
      </div>

      <div className="panel table-panel">
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>INCIDENT</th><th>LOCATION</th><th>PRIORITY</th><th>ASSIGNEE</th><th>STATUS</th><th>SLA DUE</th><th></th></tr>
            </thead>
            <tbody>
              {data.incidents.map((i) => (
                <tr key={i.id}>
                  <td>
                    <button className="incident-link" onClick={() => setSelectedId(i.id)}>
                      <span className="id">#{i.id}</span>
                      <b>{i.title}</b>
                      <small>{i.category} · {i.correlation_group} · via {i.source}</small>
                    </button>
                    {i.blocked_reason && <small className="blocked-reason">⚠ {i.blocked_reason}</small>}
                  </td>
                  <td><span className="location">{i.location || "Unspecified"}</span></td>
                  <td><span className={`priority ${i.urgency.toLowerCase()}`}>{i.urgency}</span></td>
                  <td>{i.assigned_name || "Unassigned"}</td>
                  <td><span className={statusClass(i.status)}>{i.status}</span></td>
                  <td className="date">{fmt(i.sla_due)}{i.sla_overdue && <small className="blocked-reason"> · overdue</small>}{i.escalated ? <small className="blocked-reason"> · escalated</small> : null}</td>
                  <td><button className="small-action" onClick={() => setSelectedId(i.id)}>Details ↗</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          {!data.incidents.length && <p className="empty-inline">No incidents are visible for your role yet.</p>}
        </div>
      </div>

      {selected && <IncidentDetail incident={selected} ctx={ctx} close={() => setSelectedId(null)} />}
    </section>
  );
}

function IncidentDetail({ incident, ctx, close }: { incident: Incident; ctx: Ctx; close: () => void }) {
  const { data, me, run, onError, onNotice } = ctx;
  const [status, setStatus] = useState(incident.status);
  const [note, setNote] = useState("");
  const [assignee, setAssignee] = useState(String(incident.assigned_to ?? ""));
  const [repairCost, setRepairCost] = useState("");
  const [repairReason, setRepairReason] = useState("");
  const [overrideReason, setOverrideReason] = useState("");

  useEffect(() => {
    setStatus(incident.status);
    setAssignee(String(incident.assigned_to ?? ""));
    setNote("");
  }, [incident.id, incident.status, incident.assigned_to]);

  const myStaff = data.staff.find((s) => s.username === me.username);
  const ownIncident = me.role !== "Technician" || (myStaff != null && incident.assigned_to === myStaff.id);
  const canUpdate = hasPerm(me, "update_incident") && ownIncident;
  const canAssign = hasPerm(me, "assign_incident");
  const canReserve = hasPerm(me, "reserve_part") && ownIncident;
  const canRepair = hasPerm(me, "request_repair");
  const canOverride = hasPerm(me, "request_override");
  const active = !["Closed", "Cancelled"].includes(incident.status);

  const related = data.incidents.filter((x) => x.id !== incident.id && x.correlation_group === incident.correlation_group);
  const pendingApprovals = data.approvals.filter((a) => a.incident_id === incident.id && a.status === "Pending");
  const room = data.rooms.find((r) => r.code === incident.location);
  const roomClasses = data.classes.filter((c) => c.room_code === incident.location);
  const chosenStaff = data.staff.find((s) => String(s.id) === assignee);
  const nextStates = [incident.status, ...(VALID_TRANSITIONS[incident.status] || [])].filter((x, i, a) => a.indexOf(x) === i);

  const requestOverride = async (action: "start_blocked_work" | "assign_unavailable_staff", extra: Record<string, unknown> = {}) => {
    const res = await run(() => post(`/incidents/${incident.id}/override`, { action, reason: overrideReason || "Operational need", ...extra }),
      action === "start_blocked_work" ? "Override approval requested." : "Override approval requested to assign the unavailable technician.");
    if (res?.approval) onNotice(`Override approval #${res.approval.id} is pending${res.idempotent_replay ? " (already requested)" : ""}. A manager or facilities administrator must approve it.`);
  };

  return (
    <div className="detail-overlay" role="dialog" aria-label={`Incident ${incident.id} details`}>
      <div className="detail-panel">
        <div className="detail-header">
          <div><span className="eyebrow">INCIDENT #{incident.id}</span><h2>{incident.title}</h2></div>
          <button className="icon-btn" onClick={close} aria-label="Close details">×</button>
        </div>
        <p className="detail-description">{incident.description}</p>
        <div className="detail-tags">
          <span className={`priority ${incident.urgency.toLowerCase()}`}>{incident.urgency}</span>
          <span className={statusClass(incident.status)}>{incident.status}</span>
          <span className="location">{incident.location}</span>
          {incident.sla_overdue && <span className="status cancelled">SLA overdue</span>}
          {incident.escalated ? <span className="status blocked">Escalated</span> : null}
        </div>
        <div className="detail-summary">
          <b>Incident summary</b>
          <p>{incident.summary}</p>
          <small>Correlation group: {incident.correlation_group}{related.length ? ` · linked with ${related.map((r) => `#${r.id}`).join(", ")}` : " · no other active linked incidents"}</small>
        </div>
        {incident.blocked_reason && <div className="alert error"><AlertTriangle size={16} /><span>{incident.blocked_reason}</span></div>}
        {pendingApprovals.length > 0 && (
          <div className="alert warning-box">
            <CircleHelp size={16} />
            <span>Pending approvals: {pendingApprovals.map((a) => `#${a.id} ${a.kind}`).join(", ")}. Decide them in the Approvals tab.</span>
          </div>
        )}
        {room && !room.available && active && (
          <div className="alert warning-box">
            <AlertTriangle size={16} />
            <span>Room {room.code} is out of service. Affected scheduled sessions: {roomClasses.length ? roomClasses.map((c) => `${c.course_code} ${DAY_NAMES[c.day_of_week]} ${c.start_time}-${c.end_time}`).join("; ") : "none"}.</span>
          </div>
        )}
        <div className="detail-grid">
          <div><small>Category</small><b>{incident.category}</b></div>
          <div><small>Reporter</small><b>{incident.reporter}</b></div>
          <div><small>Asset</small><b>{incident.asset || "—"}</b></div>
          <div><small>SLA due</small><b>{fmt(incident.sla_due)}</b></div>
          <div><small>Source</small><b>{incident.source}</b></div>
          <div><small>Required part</small><b>{incident.required_part ? `${incident.required_part} · ${incident.part_reserved ? "reserved" : "not reserved"}` : "—"}</b></div>
          <div><small>Repair cost approved</small><b>{rupee(incident.repair_cost || 0)}</b></div>
          <div><small>Created</small><b>{fmt(incident.created_at)}</b></div>
        </div>

        {related.length > 0 && (
          <div className="detail-block">
            <b>Related reports</b>
            {related.map((r) => (
              <p className="related-row" key={r.id}>#{r.id} {r.title} · {r.status} · {r.reporter}</p>
            ))}
          </div>
        )}

        {canUpdate && active && (
          <div className="detail-block">
            <label className="detail-label">Update state
              <select value={status} onChange={(e) => setStatus(e.target.value)}>
                {nextStates.map((s) => <option key={s}>{s}</option>)}
              </select>
            </label>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional note for the audit log" aria-label="Transition note" />
            <button className="primary-btn full-btn" disabled={status === incident.status}
              onClick={() => run(() => patch(`/incidents/${incident.id}/status`, { status, note }), `Incident #${incident.id} moved to ${status}.`)}>
              Save state transition
            </button>
          </div>
        )}

        {incident.required_part && (
          <div className="detail-block">
            <b>Parts</b>
            {incident.part_reserved ? <p className="empty-inline">Part {incident.required_part} is reserved for this incident.</p> : (
              <>
                <p className="empty-inline">Part {incident.required_part} is not reserved yet.</p>
                {canReserve && active && (
                  <button className="secondary-btn full-btn" onClick={() => run(() => post(`/incidents/${incident.id}/reserve-part`, {}), `Part ${incident.required_part} reserved.`)}>
                    Reserve {incident.required_part}
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {canAssign && active && (
          <div className="detail-block">
            <label className="detail-label">Assign technician
              <select value={assignee} onChange={(e) => setAssignee(e.target.value)}>
                <option value="">Unassigned</option>
                {data.staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} — {s.skills}{s.available ? "" : " (unavailable)"} · {s.workload}/{s.max_jobs} jobs
                  </option>
                ))}
              </select>
            </label>
            <button className="secondary-btn full-btn"
              onClick={() => run(() => post(`/incidents/${incident.id}/assign`, { staff_id: assignee ? Number(assignee) : null }), "Assignment updated.")}>
              Update assignment
            </button>
            {chosenStaff && !chosenStaff.available && canOverride && (
              <div className="override-box">
                <p className="warning-text">{chosenStaff.name} is marked unavailable. Assigning them needs a manager override.</p>
                <input value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} placeholder="Reason for override (optional)" aria-label="Override reason" />
                <button className="secondary-btn full-btn" onClick={() => requestOverride("assign_unavailable_staff", { staff_id: chosenStaff.id })}>Request override approval</button>
              </div>
            )}
          </div>
        )}

        {canOverride && incident.status === "Blocked" && active && incident.part_reserved === 0 && (
          <div className="detail-block">
            <b>Start work without the part</b>
            <p className="empty-inline">Work is blocked. A manager or facilities administrator can approve an override.</p>
            <input value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} placeholder="Reason for override (optional)" aria-label="Override reason for blocked work" />
            <button className="secondary-btn full-btn" onClick={() => requestOverride("start_blocked_work")}>Request override approval</button>
          </div>
        )}

        {canRepair && active && (
          <div className="detail-block">
            <b>Repair quote</b>
            <p className="empty-inline">Repairs below the approval threshold are auto-approved; larger repairs need a separate approver.</p>
            <div className="form-grid">
              <label className="detail-label">COST (INR)<input type="number" min="1" value={repairCost} onChange={(e) => setRepairCost(e.target.value)} placeholder="e.g. 12000" /></label>
              <label className="detail-label">REASON<input value={repairReason} onChange={(e) => setRepairReason(e.target.value)} placeholder="e.g. Rewire distribution board" /></label>
            </div>
            <button className="secondary-btn full-btn" disabled={!repairCost || Number(repairCost) <= 0}
              onClick={async () => {
                const res = await run(() => post(`/incidents/${incident.id}/repair-quote`, { cost: Number(repairCost), reason: repairReason }), "");
                if (res) {
                  if (res.approved) onNotice(`Repair costing ${rupee(Number(repairCost))} auto-approved (below threshold).`);
                  else if (res.idempotent_replay) onNotice(`Repair approval #${res.approval.id} is already pending.`);
                  else onNotice(`Repair approval #${res.approval.id} requested (${rupee(res.amount)}). Awaiting a separate approver.`);
                  setRepairCost(""); setRepairReason("");
                }
              }}>
              Submit repair quote
            </button>
          </div>
        )}

        <p className="detail-footnote"><CircleHelp size={14} /> The backend rejects invalid transitions, unavailable staff, out-of-stock reservations and self-approval, regardless of the UI.</p>
      </div>
    </div>
  );
}
