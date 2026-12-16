import { useEffect, useRef, useState } from "react";
import CinematicScene from "./CinematicScene";

/**
 * Cinematic opening sequence — a golden-hour aerial fly-through of the
 * procedural campus, followed by an elegant CampusOps logo reveal.
 * Plays once per browser session, is skipped for reduced motion, and offers
 * Skip plus Escape/Enter/Space. The curtain lifts into the live page.
 */
const DURATION = 7200;

export default function IntroSequence({ onDone }: { onDone: () => void }) {
  const [leaving, setLeaving] = useState(false);
  const [count, setCount] = useState(0);
  const startedLeaving = useRef(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  const leave = () => {
    if (startedLeaving.current) return;
    startedLeaving.current = true;
    setLeaving(true);
    window.setTimeout(() => onDoneRef.current(), 900);
  };

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const started = performance.now();
    const countTimer = window.setInterval(() => {
      const progress = Math.min(1, (performance.now() - started) / DURATION);
      setCount(Math.round(progress * 100));
      if (progress >= 1) window.clearInterval(countTimer);
    }, 50);

    const autoLeave = window.setTimeout(() => {
      if (startedLeaving.current) return;
      startedLeaving.current = true;
      setLeaving(true);
      window.setTimeout(() => onDoneRef.current(), 900);
    }, DURATION);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" || event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        if (!startedLeaving.current) {
          startedLeaving.current = true;
          setLeaving(true);
          window.setTimeout(() => onDoneRef.current(), 900);
        }
      }
    };
    window.addEventListener("keydown", onKey);

    return () => {
      window.clearInterval(countTimer);
      window.clearTimeout(autoLeave);
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  return (
    <div className={`intro ${leaving ? "leaving" : ""}`} role="dialog" aria-modal="true" aria-label="Opening sequence">
      <span className="sr-only">Opening Horizon Campus — CampusOps Nexus. Press Escape to skip.</span>
      <div className="intro-scene">
        <CinematicScene variant="intro" />
      </div>
      <div className="intro-vignette" aria-hidden="true" />
      <div className="intro-grain" aria-hidden="true" />

      <div className="intro-top">
        <div className="intro-brand">
          <img src="/horizon-mark.png" alt="" />
          <span>HORIZON CAMPUS <i>/</i> CAMPUSOPS NEXUS</span>
        </div>
        <button className="intro-skip" type="button" onClick={leave}>
          Skip intro <span aria-hidden="true">→</span>
        </button>
      </div>

      <div className="intro-stage" aria-hidden="true">
        <div className="intro-emblem"><img src="/horizon-mark.png" alt="" /></div>
        <span className="intro-kicker">CAMPUSOPS NEXUS PRESENTS</span>
        <h1 className="intro-title">
          <span className="word-a">HORIZON</span>
          <span className="word-b">Campus</span>
        </h1>
        <div className="intro-rule" />
        <p className="intro-sub">INTELLIGENT CAMPUS OPERATIONS PLATFORM</p>
      </div>

      <div className="intro-foot" aria-hidden="true">
        <span className="intro-count">{String(count).padStart(3, "0")} <i>/ 100</i></span>
        <div className="intro-progress"><i style={{ transform: `scaleX(${count / 100})` }} /></div>
        <span className="intro-foot-note">HORIZON CAMPUS · FICTIONAL CAMPUS DATASET</span>
      </div>
    </div>
  );
}
