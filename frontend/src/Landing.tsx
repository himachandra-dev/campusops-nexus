import { Suspense, lazy, useEffect, useRef, useState } from "react";
import {
  Activity, ArrowRight, ArrowUpRight, BarChart3, CalendarDays, CheckCircle2, ClipboardList,
  MessageSquare, Package, ShieldCheck, Users,
} from "lucide-react";
import { api } from "./api";
const CinematicScene = lazy(() => import("./CinematicScene"));
import { Reveal, usePrefersReducedMotion } from "./motion";
import type { PublicSummary } from "./types";

/**
 * Public landing page — "Midnight Atlas" layout.
 * All facts come from the project's own wording (README / original app) or the
 * live backend (`/api/public/summary`). No invented names, counts or sample data.
 */

const STEPS = [
  {
    step: "01",
    title: "Report",
    body: "Send a problem in natural language through the form, the chat assistant or a simulated email. Deterministic rules extract the issue type, location, urgency and assets, and ask for a missing location before creating anything.",
  },
  {
    step: "02",
    title: "Coordinate",
    body: "Similar reports link into one correlation group. Assignment ranks staff by skills, workload, availability and priority. Room bookings check the class timetable, and stock is reserved against the work order.",
  },
  {
    step: "03",
    title: "Decide",
    body: "Purchases, costly repairs and unavailable-staff or unavailable-room overrides go to an approver who is not the requester. SLA due times escalate overdue work once, and every step is kept in the event log.",
  },
];

const FEATURES = [
  {
    icon: MessageSquare,
    span: "s6 feature-card--dark",
    title: "Natural-language incident intake",
    body: "Form, chat and simulated email all create the same structured incident. Missing details get a clarification question instead of a half-filled record.",
  },
  {
    icon: ClipboardList,
    span: "s3",
    title: "Similar-incident detection",
    body: "Reports are correlated by category, location and keywords into one correlation group, so repeated faults are handled together.",
  },
  {
    icon: Users,
    span: "s3",
    title: "Skill-aware staff assignment",
    body: "Technicians are ranked by skills, workload, availability and priority. Marking a technician unavailable reassigns the open work.",
  },
  {
    icon: CalendarDays,
    span: "s4",
    title: "Room booking conflict checks",
    body: "Double-bookings and timetable clashes are rejected with the affected classes and free alternative rooms. Unavailable-room overrides need approval.",
  },
  {
    icon: Package,
    span: "s4",
    title: "Inventory reservation",
    body: "Parts are reserved on the work order. Unavailable stock blocks the incident and raises a purchase request instead of silently failing.",
  },
  {
    icon: ShieldCheck,
    span: "s4",
    title: "Approvals with no self-approval",
    body: "Purchase, repair and override approvals are permissioned by role, checked again before execution, and never approved by the requester.",
  },
  {
    icon: Activity,
    span: "s5",
    title: "SLA due times and escalation",
    body: "Every incident gets an SLA due time from its urgency. Overdue incidents escalate once and notify the manager and the facilities desk.",
  },
  {
    icon: BarChart3,
    span: "s7",
    title: "Dashboard analytics",
    body: "Open requests, resolution rate, SLA compliance, recurring faults, shortages and staff utilisation are computed from the database.",
  },
];

// The two seeded disruption scenarios from the original project README.
const SCENARIOS = [
  {
    tag: "FILE 01",
    title: "Exam room outage",
    quote: "Projector sparks and power failure in Block A Room 101 before tomorrow's exam.",
    body: "The incident is marked Critical, linked to room A-101 and surfaced on the dashboard. The booking check shows the affected exam and free alternative rooms. Resolving the incident returns the room to service.",
  },
  {
    tag: "FILE 02",
    title: "Part shortage / Wi-Fi cluster",
    quote: "“Wi-Fi down in library, cannot connect” more than once, then “Need replacement access point.”",
    body: "Similar library reports are correlated. The access point has no stock, so the work order is blocked and a purchase approval request is raised for the Procurement Approver.",
  },
];

const TICKER = [
  "Cinematic 3D campus twin", "Form intake", "Chat intake", "Simulated email", "Correlation groups",
  "Skill-aware assignment", "Timetable-safe bookings", "Stock reservation", "Purchase approvals",
  "Repair approvals", "Override approvals", "SLA escalation", "Notification outbox", "Live analytics",
];

export default function Landing({ onEnter }: { onEnter: () => void }) {
  const [scrolled, setScrolled] = useState(false);
  const [summary, setSummary] = useState<PublicSummary | null>(null);
  const [summaryFailed, setSummaryFailed] = useState(false);
  const artRef = useRef<HTMLDivElement | null>(null);
  const reduced = usePrefersReducedMotion();

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      setScrolled(y > 24);
      if (artRef.current && !reduced) {
        artRef.current.style.transform = `translate3d(0, ${Math.min(60, y * 0.07).toFixed(1)}px, 0)`;
      }
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [reduced]);

  useEffect(() => {
    const controller = new AbortController();
    api<PublicSummary>("/public/summary", { signal: controller.signal })
      .then((data) => {
        setSummary(data);
        document.title = `${data.name} | ${data.platform}`;
      })
      .catch(() => {
        if (!controller.signal.aborted) setSummaryFailed(true);
      });
    return () => controller.abort();
  }, []);

  const counts = summary?.counts;
  const sla = summary?.sla_hours;
  const slaLine = sla
    ? `SLA windows are Critical ${sla.Critical}h, High ${sla.High}h, Medium ${sla.Medium}h and Low ${sla.Low}h. Overdue incidents escalate once and notify the manager and the facilities desk.`
    : "Every incident gets an SLA due time from its urgency. Overdue incidents escalate once and notify the manager and the facilities desk.";

  return (
    <div className="landing">
      <header className={`landing-nav ${scrolled ? "scrolled" : ""}`}>
        <a className="brand" href="#top" aria-label="Horizon Campus home">
          <span className="brand-icon"><img src="/horizon-mark.png" alt="" /></span>
          <span className="brand-text"><b>CampusOps <em>Nexus</em></b><small>HORIZON CAMPUS</small></span>
        </a>
        <nav className="landing-links" aria-label="Landing sections">
          <a href="#how">How it works</a>
          <a href="#workflows">Workflows</a>
          <a href="#scenarios">Scenarios</a>
          <a href="#roles">Roles</a>
        </nav>
        <button className="cta-btn solid small" onClick={onEnter}>Sign in <ArrowRight size={15} /></button>
      </header>

      <main id="top">
        <section className="hero">
          <div className="hero-copy">
            <Reveal className="hero-eyebrow"><span className="tick" /> CAMPUSOPS NEXUS — HORIZON CAMPUS</Reveal>
            <Reveal delay={80}>
              <h1 className="hero-title">A campus that thinks<br /><em>ahead of you.</em></h1>
            </Reveal>
            <Reveal delay={160}>
              <p className="hero-lede">
                The intelligent campus operations and digital twin platform for complaints, facilities,
                rooms, stock, staff and approvals. CampusOps Nexus turns natural-language reports into
                coordinated, accountable action.
              </p>
            </Reveal>
            <Reveal delay={230} className="hero-actions">
              <button className="cta-btn solid" onClick={onEnter}>Enter the command centre <ArrowRight size={17} /></button>
              <a className="cta-btn ghost" href="#how">Explore the platform <ArrowUpRight size={16} /></a>
            </Reveal>
            {counts && summary && (
              <Reveal delay={300} className="hero-facts">
                <div><b>{counts.rooms}</b><span>rooms in {counts.buildings} buildings</span></div>
                <div><b>{counts.staff}</b><span>maintenance staff</span></div>
                <div><b>{counts.inventory_items}</b><span>inventory items</span></div>
                <div><b>{counts.class_slots}</b><span>weekly class &amp; exam slots</span></div>
                <div><b>{summary.roles.length}</b><span>roles with scoped permissions</span></div>
              </Reveal>
            )}
          </div>

          <Reveal delay={180} className="hero-art" as="div">
            <div ref={artRef} className="hero-art-inner">
              <figure className="shot shot-main">
                <img src="/images/campus-day.jpg" alt="Architectural render of a campus with academic blocks and green roofs at golden hour" />
                <figcaption>FIG. 01 — CAMPUS AT GOLDEN HOUR</figcaption>
              </figure>
              <figure className="shot shot-sub">
                <img src="/images/campus-night.jpg" alt="Architectural render of the campus at night with lit paths and a central rotunda" />
                <figcaption>FIG. 02 — CAMPUS AT NIGHT</figcaption>
              </figure>
              <span className="shot-stamp">HORIZON CAMPUS <i>·</i> LIVE DIGITAL TWIN</span>
            </div>
            <div className="hero-art-meta">
              <span>ARCHITECTURAL RENDERS</span>
              <span>SCROLL TO EXPLORE</span>
            </div>
          </Reveal>
        </section>

        <div className="ticker" aria-hidden="true">
          <div className="ticker-track">
            {[0, 1].map((copy) => (
              <div className="ticker-group" key={copy}>
                {TICKER.map((item) => <span className="ticker-item" key={`${copy}-${item}`}>{item}</span>)}
              </div>
            ))}
          </div>
        </div>

        <section className="model-band" aria-labelledby="model-title">
          <div className="atl-inner model-grid">
            <Reveal className="model-copy">
              <span className="sec-no">INTERACTIVE DIGITAL TWIN</span>
              <h2 id="model-title" className="section-title">A living campus you can <em>turn in your hand.</em></h2>
              <p className="section-lede">
                An original procedural Three.js campus: a domed central hall and clock tower, academic wings,
                colonnades, ring boulevard, gardens, reflecting pond and golden-hour light. Move your pointer to tilt it.
                Open the 3D Campus tab in the console for the full twin with day, night and weather environments,
                building selection and live incident markers.
              </p>
              <div className="model-meta">
                <span>THREE.JS</span><span>NO EXTERNAL MODELS</span><span>WEBGL + SVG FALLBACK</span>
              </div>
            </Reveal>
            <Reveal delay={120} className="model-stage">
              <Suspense fallback={null}>
                <CinematicScene variant="hero" className="model-scene" />
              </Suspense>
              <span className="fig-tag">FIG. 03 — PROCEDURAL CAMPUS TWIN</span>
            </Reveal>
          </div>
        </section>

        <section id="how" className="atl-section">
          <div className="atl-inner">
            <Reveal className="section-head">
              <span className="sec-no">01 / HOW IT WORKS</span>
              <h2 className="section-title">From report <em>to resolution.</em></h2>
              <p className="section-lede">Three steps, enforced by the FastAPI backend: report, coordinate, decide. Permissions, stock and scheduling are checked on the server, not just in the interface.</p>
            </Reveal>
            <ol className="step-list">
              {STEPS.map((p, i) => (
                <Reveal as="li" key={p.step} delay={i * 90} className="step-row">
                  <span className="step-no">{p.step}</span>
                  <div className="step-copy"><h3>{p.title}</h3><p>{p.body}</p></div>
                  <span className="step-arrow" aria-hidden="true">→</span>
                </Reveal>
              ))}
            </ol>
          </div>
        </section>

        <section id="workflows" className="atl-section">
          <div className="atl-inner">
            <Reveal className="section-head">
              <span className="sec-no">02 / INCLUDED WORKFLOWS</span>
              <h2 className="section-title">Engineered to <em>be relied on.</em></h2>
              <p className="section-lede">These are the workflows the project brief asks for, each one backed by API routes, SQLite persistence and backend tests.</p>
            </Reveal>
            <div className="bento">
              {FEATURES.map((f, i) => (
                <Reveal key={f.title} delay={(i % 3) * 70} className={`feature-card ${f.span}`}>
                  <div className="feature-top">
                    <span className="feature-index">{String(i + 1).padStart(2, "0")}</span>
                    <span className="feature-icon"><f.icon size={19} /></span>
                  </div>
                  <h3>{f.title}</h3>
                  <p>{f.title === "SLA due times and escalation" ? slaLine : f.body}</p>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        <section id="scenarios" className="atl-section alt">
          <div className="atl-inner">
            <Reveal className="section-head">
              <span className="sec-no">03 / TRY IT IN THE CONSOLE</span>
              <h2 className="section-title">Two seeded <em>disruption scenarios.</em></h2>
              <p className="section-lede">Both scenarios from the original project brief can be replayed with the seeded accounts. Every state change is real.</p>
            </Reveal>
            <div className="case-grid">
              {SCENARIOS.map((s, i) => (
                <Reveal key={s.title} delay={i * 100} as="article" className="case-card">
                  <span className="case-file">{s.tag}</span>
                  <h3>{s.title}</h3>
                  <blockquote className="case-quote">{s.quote}</blockquote>
                  <p>{s.body}</p>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        <section id="references" className="atl-section alt">
          <div className="atl-inner">
            <Reveal className="section-head">
              <span className="sec-no">04 / VISUAL REFERENCES</span>
              <h2 className="section-title">The boards that shaped <em>the console.</em></h2>
              <p className="section-lede">Reference boards from the project moodboard: a dark command-centre layout and a light operations layout. They guided the information density, data-visualisation style and spatial hierarchy of the live console.</p>
            </Reveal>
            <div className="ref-grid">
              <Reveal as="figure" className="ref-card ref-dark">
                <div className="ref-frame">
                  <img src="/images/ops-dark.jpg" alt="Reference board: dark operations command-centre dashboard layout" loading="lazy" />
                </div>
                <figcaption><span>REF. A</span> Dark command-centre reference</figcaption>
              </Reveal>
              <Reveal as="figure" delay={100} className="ref-card ref-light">
                <div className="ref-frame">
                  <img src="/images/ops-light.jpg" alt="Reference board: light operations dashboard with charts and timeline" loading="lazy" />
                </div>
                <figcaption><span>REF. B</span> Light operations reference</figcaption>
              </Reveal>
            </div>
          </div>
        </section>

        <section id="roles" className="atl-section">
          <div className="atl-inner">
            <Reveal className="section-head">
              <span className="sec-no">05 / ROLES AND PERMISSIONS</span>
              <h2 className="section-title">Six roles, loaded <em>from the backend.</em></h2>
              <p className="section-lede">New sign-ups get Student / Faculty access. Privileged roles are assigned by an administrator. Approvers can never approve their own request.</p>
            </Reveal>
            {summary ? (
              <ul className="role-index">
                {summary.roles.map((r, i) => (
                  <Reveal as="li" key={r.name} delay={i * 60} className="role-row">
                    <span className="role-num">{String(i + 1).padStart(2, "0")}</span>
                    <b>{r.name}</b>
                    <span className="role-authority">{r.authority}</span>
                    <CheckCircle2 size={17} />
                  </Reveal>
                ))}
              </ul>
            ) : (
              <p className="landing-note">
                {summaryFailed ? "The API is not reachable. Start the backend server to load roles, permissions and campus counts." : "Loading roles and campus counts from the API…"}
              </p>
            )}
          </div>
        </section>

        <section className="cta-wrap">
          <div className="atl-inner">
            <Reveal className="cta-band">
              <span className="eyebrow">CAMPUSOPS NEXUS</span>
              <h2>Step inside <em>Horizon Campus.</em></h2>
              <p>Use a seeded demo role or create a Student / Faculty account. The campus dataset is fictional and resets cleanly on a fresh database.</p>
              <div className="hero-actions">
                <button className="cta-btn solid" onClick={onEnter}>Sign in <ArrowRight size={17} /></button>
              </div>
              {summary && (
                <div className="cta-meta">
                  <span>{summary.platform} v{summary.version}</span>
                  <span>Intake: {summary.intake_channels.join(" · ")}</span>
                  <span>Approvals: {summary.approval_kinds.join(" · ")}</span>
                </div>
              )}
            </Reveal>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div className="brand small">
          <span className="brand-icon"><img src="/horizon-mark.png" alt="" /></span>
          <span className="brand-text"><b>CampusOps <em>Nexus</em></b><small>INTELLIGENT CAMPUS OPERATIONS</small></span>
        </div>
        <p>Fictional campus dataset · Original procedural 3D campus and visual identity. Not affiliated with any real institution.</p>
        <div className="landing-footer-links">
          <a href="#how">How it works</a><a href="#workflows">Workflows</a><a href="#roles">Roles</a>
          <button className="link-btn" onClick={onEnter}>Sign in</button>
        </div>
      </footer>
    </div>
  );
}
