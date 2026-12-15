import { useEffect, useRef, useState } from "react";

/**
 * Original animated opening sequence. The project has no video file, so this
 * replaces the old procedural fly-through with a skippable, session-scoped
 * title sequence drawn in CSS and SVG. It runs once per browser session, is
 * skipped for reduced-motion users, and lifts away to reveal the live page.
 */
export default function IntroSequence({ onDone }: { onDone: () => void }) {
  const [leaving, setLeaving] = useState(false);
  const [count, setCount] = useState(0);
  const startedLeaving = useRef(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const started = performance.now();
    const countTimer = window.setInterval(() => {
      const progress = Math.min(1, (performance.now() - started) / 2150);
      setCount(Math.round(progress * 100));
      if (progress >= 1) window.clearInterval(countTimer);
    }, 50);

    let doneTimer = 0;
    const leave = () => {
      if (startedLeaving.current) return;
      startedLeaving.current = true;
      setLeaving(true);
      doneTimer = window.setTimeout(() => onDoneRef.current(), 650);
    };
    const autoLeave = window.setTimeout(leave, 2400);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" || event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        leave();
      }
    };
    window.addEventListener("keydown", onKey);

    return () => {
      window.clearInterval(countTimer);
      window.clearTimeout(autoLeave);
      window.clearTimeout(doneTimer);
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  return (
    <div className={`intro ${leaving ? "leaving" : ""}`} role="dialog" aria-modal="true" aria-label="Opening sequence">
      <span className="sr-only">Opening Horizon Campus — CampusOps Nexus. Press Escape to skip.</span>
      <div className="intro-grid" aria-hidden="true" />
      <div className="intro-sun" aria-hidden="true" />

      <div className="intro-top">
        <div className="intro-brand">
          <img src="/horizon-mark.png" alt="" />
          <span>HORIZON CAMPUS <i>/</i> CAMPUSOPS NEXUS</span>
        </div>
        <button className="intro-skip" type="button" onClick={() => {
          if (startedLeaving.current) return;
          startedLeaving.current = true;
          setLeaving(true);
          window.setTimeout(() => onDoneRef.current(), 650);
        }}>
          Skip intro <span aria-hidden="true">→</span>
        </button>
      </div>

      <div className="intro-stage" aria-hidden="true">
        <span className="intro-kicker">INTELLIGENT CAMPUS OPERATIONS</span>
        <div className="intro-word"><span>HORIZON</span></div>
        <div className="intro-word intro-word-em"><em>Campus</em></div>
        <p className="intro-sub">COMPLAINTS · FACILITIES · ROOMS · STOCK · STAFF · APPROVALS</p>
      </div>

      <svg className="intro-skyline" viewBox="0 0 1440 190" preserveAspectRatio="none" aria-hidden="true">
        <rect x="60" y="112" width="130" height="78" />
        <rect x="210" y="70" width="86" height="120" />
        <rect x="316" y="126" width="170" height="64" />
        <rect x="506" y="88" width="64" height="102" />
        <rect x="590" y="54" width="118" height="136" className="accent" />
        <rect x="728" y="118" width="190" height="72" />
        <rect x="938" y="82" width="78" height="108" />
        <rect x="1036" y="128" width="150" height="62" />
        <rect x="1206" y="96" width="92" height="94" />
        <rect x="1318" y="140" width="70" height="50" />
        <circle cx="649" cy="42" r="16" className="accent-fill" />
        <line x1="0" y1="189" x2="1440" y2="189" />
      </svg>

      <div className="intro-foot" aria-hidden="true">
        <span className="intro-count">{String(count).padStart(3, "0")} <i>/ 100</i></span>
        <div className="intro-progress"><i style={{ transform: `scaleX(${count / 100})` }} /></div>
        <span className="intro-foot-note">HORIZON CAMPUS · FICTIONAL CAMPUS DATASET</span>
      </div>
    </div>
  );
}
