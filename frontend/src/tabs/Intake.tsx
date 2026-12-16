import { useState } from "react";
import { ArrowUpRight, ClipboardList, Mail, MessageSquare, Send, Sparkles, Zap } from "lucide-react";
import { describeError, post } from "../api";
import { hasPerm } from "../types";
import type { Ctx, Incident } from "../types";
import { fmt, statusClass } from "../format";

const newKey = (): string =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

type IntakeMode = "form" | "chat" | "email";

/** Shared smart-intake panel: form, chat assistant and simulated email. */
export function IntakePanel({ ctx, initialMode = "form" }: { ctx: Ctx; initialMode?: IntakeMode }) {
  const { me, refresh, onError, onNotice } = ctx;
  const [mode, setMode] = useState<IntakeMode>(initialMode);

  // --- form intake
  const [text, setText] = useState("");
  const [preview, setPreview] = useState<any | null>(null);
  const [eventKey, setEventKey] = useState(newKey);
  const [busy, setBusy] = useState(false);

  // --- chat intake
  const [chat, setChat] = useState<{ sessionId: number; messages: { id: number; role: string; content: string }[]; completed: boolean; incident?: Incident | null } | null>(null);
  const [chatInput, setChatInput] = useState("");

  // --- email intake
  const [emailSender, setEmailSender] = useState("");
  const [emailSubject, setEmailSubject] = useState("");
  const [emailBody, setEmailBody] = useState("");
  const [emailKey, setEmailKey] = useState(newKey);
  const [emailResult, setEmailResult] = useState<any | null>(null);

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

  if (!hasPerm(me, "create_incident")) {
    return (
      <div className="panel">
        <div className="panel-title"><div className="panel-icon purple"><Zap size={18} /></div><div><h3>Smart intake</h3><p>Your role can view requests but cannot create new ones.</p></div></div>
        <p className="empty-inline">Sign in as a Student / Faculty, Technician, Manager, Facilities or System Admin account to report an issue.</p>
      </div>
    );
  }

  return (
    <div className="panel intake-panel">
      <div className="panel-title">
        <div className="panel-icon purple"><Sparkles size={18} /></div>
        <div><h3>AI issue intake</h3><p>Describe the issue naturally. The rules engine extracts fields, flags missing details and links related reports.</p></div>
      </div>
      <div className="intake-modes" role="tablist" aria-label="Intake channel">
        <button className={`mode-btn ${mode === "form" ? "active" : ""}`} onClick={() => setMode("form")}><ClipboardList size={14} /> Form</button>
        <button className={`mode-btn ${mode === "chat" ? "active" : ""}`} onClick={() => setMode("chat")}><MessageSquare size={14} /> Chat assistant</button>
        <button className={`mode-btn ${mode === "email" ? "active" : ""}`} onClick={() => setMode("email")}><Mail size={14} /> Simulated email</button>
      </div>

      {mode === "form" && (
        <>
          <textarea value={text} onChange={(e) => { setText(e.target.value); setPreview(null); }} placeholder="Example: Projector sparks and power failure in Block A Room 101 before tomorrow's exam" rows={3} aria-label="Issue description" />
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
              <button className="primary-btn" style={{ alignSelf: "flex-start" }} onClick={startChat} disabled={busy}><MessageSquare size={15} /> Start chat intake</button>
            </>
          ) : (
            <>
              <div className="chat-log" aria-live="polite">
                {chat.messages.map((m) => (
                  <div key={m.id} className={`chat-msg ${m.role}`}><b>{m.role === "user" ? "You" : "Campus assistant"}</b><p>{m.content}</p></div>
                ))}
              </div>
              {chat.completed ? (
                <button className="secondary-btn" style={{ alignSelf: "flex-start" }} onClick={() => setChat(null)}>Start another conversation</button>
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
  );
}

/** Full-page AI intake workspace with recent reports and guidance. */
export default function Intake({ ctx, onOpenIncident }: { ctx: Ctx; onOpenIncident: (id: number) => void }) {
  const { data } = ctx;
  const recent = [...data.incidents].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()).slice(0, 6);

  return (
    <section>
      <div className="section-heading">
        <div>
          <h2>Describe it once. <em>We route the rest.</em></h2>
          <p>Form, chat and simulated email all pass through the same deterministic extraction rules. Missing details become a question, not a half-filled record.</p>
        </div>
      </div>

      <div className="intake-layout">
        <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
          <IntakePanel ctx={ctx} />
          <div className="panel">
            <div className="panel-head">
              <div><h3>Latest intakes</h3><p>Newest visible reports in your scope</p></div>
              <span className="badge">{data.incidents.length} total</span>
            </div>
            <div className="corridor">
              {recent.map((i) => (
                <div className="corridor-row" key={i.id}>
                  <div>
                    <b>#{i.id} · {i.title}</b>
                    <small>{i.location || "Unspecified"} · {i.category} · via {i.source} · {fmt(i.created_at)}</small>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span className={statusClass(i.status)}>{i.status}</span>
                    <button className="small-action" onClick={() => onOpenIncident(i.id)}>Open <ArrowUpRight size={13} /></button>
                  </div>
                </div>
              ))}
              {!recent.length && <p className="empty-inline">No reports yet. Use the panel above to create the first one.</p>}
            </div>
          </div>
        </div>

        <div className="intake-aside">
          <div className="panel">
            <div className="panel-title"><div className="panel-icon orange"><Sparkles size={18} /></div><div><h3>What the engine extracts</h3><p>Deterministic rules; permissions and stock stay outside the parser.</p></div></div>
            <ul className="intake-tip-list">
              <li><b>Issue type</b><span>Electrical, plumbing, IT / network, HVAC, furniture, equipment and other categories from keywords.</span></li>
              <li><b>Location</b><span>Block and room codes such as “A-101” or “Block B Room 201”, validated against the campus room register.</span></li>
              <li><b>Urgency</b><span>Critical, High, Medium or Low, which sets the SLA due window on creation.</span></li>
              <li><b>Assets &amp; parts</b><span>Projector, Wi-Fi access point, ceiling fan and other assets, plus the required parts to reserve.</span></li>
            </ul>
          </div>
          <div className="panel">
            <div className="panel-title"><div className="panel-icon green"><MessageSquare size={18} /></div><div><h3>Try a scenario</h3><p>Examples from the two seeded disruption scenarios.</p></div></div>
            <p className="empty-inline">“Projector sparks and power failure in Block A Room 101 before tomorrow's exam.”</p>
            <p className="empty-inline">“Wi-Fi down in library, cannot connect.”</p>
            <p className="empty-inline">“Water leak from pipe in washroom at Block B Room 201, urgent.”</p>
          </div>
        </div>
      </div>
    </section>
  );
}
