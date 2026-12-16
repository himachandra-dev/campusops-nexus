import { useEffect, useState } from "react";
import { Activity as ActivityIcon, Bell, Cpu, Mail, RefreshCw, Zap } from "lucide-react";
import { api, describeError } from "../api";
import { hasPerm } from "../types";
import type { Ctx } from "../types";
import { deliveryLabel, fmt } from "../format";

export default function Activity({ ctx }: { ctx: Ctx }) {
  const { data, me } = ctx;
  const canEvents = hasPerm(me, "view_analytics");
  const canInbox = hasPerm(me, "read_all") || data.emails.length > 0;
  const [events, setEvents] = useState<any[]>([]);
  const [eventsError, setEventsError] = useState("");
  const [loadingEvents, setLoadingEvents] = useState(false);

  const loadEvents = async () => {
    if (!canEvents) return;
    setLoadingEvents(true); setEventsError("");
    try { setEvents(await api("/events")); }
    catch (err) { setEventsError(describeError(err)); }
    finally { setLoadingEvents(false); }
  };
  useEffect(() => { loadEvents(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  return (
    <section>
      <div className="section-heading">
        <div>
          <h2>Notifications &amp; activity</h2>
          <p>Email and webhook notifications are persisted in an outbox. Delivery is attempted only when a provider is configured.</p>
        </div>
        <div className="integration-chips">
          <span className={`badge ${data.integrations.email === "resend" ? "sent" : "queued"}`}>Email: {data.integrations.email === "resend" ? "Resend API configured" : "outbox only (no RESEND_API_KEY)"}</span>
          <span className={`badge ${data.integrations.webhook === "configured" ? "sent" : "queued"}`}>Webhook: {data.integrations.webhook === "configured" ? "configured" : "outbox only (no WEBHOOK_URL)"}</span>
        </div>
      </div>

      <div className="panel">
        <div className="panel-title"><div className="panel-icon purple"><Bell size={18} /></div><div><h3>Notification outbox</h3><p>Status “Queued” means no provider accepted the message. “Sent” appears only after the provider confirms success.</p></div></div>
        {data.notifications.map((n) => (
          <div className="event-row" key={n.id}>
            <div className="event-icon">{n.channel === "webhook" ? <Zap size={16} /> : <Bell size={16} />}</div>
            <div className="event-copy">
              <b>{n.subject}</b>
              <p>{n.body}</p>
              <small>{n.channel} → {n.recipient} · {fmt(n.created_at)}{n.sent_at ? ` · sent ${fmt(n.sent_at)}` : ""}{n.error ? ` · ${n.error}` : ""}</small>
            </div>
            <span className={`badge ${n.status}`}>{deliveryLabel(n.status)}</span>
          </div>
        ))}
        {!data.notifications.length && <p className="empty-inline">No notifications visible for your role. Create or update an incident to generate notifications.</p>}
      </div>

      {canInbox && (
        <div className="panel">
          <div className="panel-title"><div className="panel-icon blue"><Mail size={18} /></div><div><h3>Simulated email inbox</h3><p>Inbound messages received through the simulated email channel.</p></div></div>
          {data.emails.map((e) => (
            <div className="event-row" key={e.id}>
              <div className="event-icon"><Mail size={16} /></div>
              <div className="event-copy">
                <b>{e.subject || "(no subject)"}</b>
                <p>{e.body}</p>
                <small>{e.sender} · {fmt(e.received_at)} · {e.message}</small>
              </div>
              <span className={`badge ${e.status === "processed" ? "sent" : e.status === "needs_clarification" ? "failed" : "queued"}`}>{e.status.replace(/_/g, " ")}</span>
            </div>
          ))}
          {!data.emails.length && <p className="empty-inline">Inbox is empty. Use “AI Issue Intake → Simulated email” to send a message in.</p>}
        </div>
      )}

      <div className="panel">
        <div className="panel-head">
          <div><h3>Audit event log</h3><p>Immutable record of state changes, approvals, bookings and escalations.</p></div>
          {canEvents && <button className="small-action" onClick={loadEvents} disabled={loadingEvents}><RefreshCw size={13} className={loadingEvents ? "spin" : ""} /> {loadingEvents ? "Loading…" : "Refresh"}</button>}
        </div>
        {!canEvents && <p className="empty-inline">The event log is visible to roles with analytics access.</p>}
        {eventsError && <p className="warning-text">{eventsError}</p>}
        {canEvents && events.map((e) => {
          let payload = e.payload;
          try { payload = JSON.stringify(JSON.parse(e.payload)); } catch { /* keep raw */ }
          return (
            <div className="event-row" key={e.id}>
              <div className="event-icon"><ActivityIcon size={16} /></div>
              <div className="event-copy"><b>{e.event_type}</b><p className="mono">{payload}</p><small>{fmt(e.created_at)} · key {e.event_key}</small></div>
            </div>
          );
        })}
        {canEvents && !events.length && !loadingEvents && !eventsError && <p className="empty-inline">No events logged yet.</p>}
        <p className="detail-footnote"><Cpu size={14} /> Integration status is reported by the backend at /api/health.</p>
      </div>
    </section>
  );
}
