import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import {
  AlertTriangle, BarChart3, Bell, CalendarDays, CheckCircle2, ChevronDown, ClipboardList,
  LayoutDashboard, Landmark, LogOut, Package, Plus, RefreshCw, Settings, ShieldCheck, Sparkles, Users, X,
} from "lucide-react";
import { ApiError, api, describeError, getToken, post, setToken } from "./api";
import Landing from "./Landing";
import { AuthScreen } from "./Onboarding";

// The opening sequence owns the intro Three.js scene — load it only when it will play.
const IntroSequence = lazy(() => import("./IntroSequence"));

// The 3D digital twin is the heaviest view — load it only when the tab is opened.
const CampusTwin = lazy(() => import("./CampusTwin"));
import Overview from "./tabs/Overview";
import Incidents from "./tabs/Incidents";
import Intake from "./tabs/Intake";
import Resources from "./tabs/Resources";
import Bookings from "./tabs/Bookings";
import Approvals from "./tabs/Approvals";
import Analytics from "./tabs/Analytics";
import ActivityTab from "./tabs/Activity";
import Administration from "./tabs/Administration";
import type { Ctx, Dashboard, Me } from "./types";

const NAV = [
  { name: "Overview", icon: LayoutDashboard },
  { name: "3D Campus", icon: Landmark },
  { name: "Incidents", icon: ClipboardList },
  { name: "Intake", icon: Sparkles },
  { name: "Staff", icon: Users },
  { name: "Bookings", icon: CalendarDays },
  { name: "Inventory", icon: Package },
  { name: "Approvals", icon: ShieldCheck },
  { name: "Notifications", icon: Bell },
  { name: "Analytics", icon: BarChart3 },
  { name: "Administration", icon: Settings },
];

const TITLES: Record<string, string> = {
  Overview: "Operations Dashboard",
  "3D Campus": "Campus Digital Twin",
  Incidents: "Incident Management",
  Intake: "AI Issue Intake",
  Staff: "Staff & Technicians",
  Bookings: "Room Booking",
  Inventory: "Inventory & Facilities",
  Approvals: "Approvals",
  Notifications: "Notifications & Activity",
  Analytics: "Analytics",
  Administration: "Administration & Settings",
};

function BootLoader({ label }: { label: string }) {
  return (
    <div className="boot-screen" role="status" aria-live="polite">
      <div className="boot-mark">
        <img src="/horizon-mark.png" alt="" />
      </div>
      <p>{label}</p>
      <div className="boot-bar"><i /></div>
    </div>
  );
}

export default function App() {
  const [view, setView] = useState<"landing" | "auth">("landing");
  const [booting, setBooting] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [identity, setIdentity] = useState<Me | null>(null);
  const [loginUser, setLoginUser] = useState("facilities");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);
  const [authMode, setAuthMode] = useState<"signin" | "signup">("signin");
  const [signupName, setSignupName] = useState("");
  const [signupUser, setSignupUser] = useState("");
  const [signupPassword, setSignupPassword] = useState("");
  const [signupMessage, setSignupMessage] = useState("");
  const [tab, setTab] = useState("Overview");
  const [data, setData] = useState<Dashboard | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [selectedIncident, setSelectedIncident] = useState<number | null>(null);
  const [intakeSignal, setIntakeSignal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [clock, setClock] = useState(() => new Date());
  // The cinematic opening plays once per browser session and never for reduced motion.
  const [introActive, setIntroActive] = useState<boolean>(() => {
    try {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
      return sessionStorage.getItem("horizon-intro-seen") !== "1";
    } catch {
      return false;
    }
  });

  const finishIntro = useCallback(() => {
    try { sessionStorage.setItem("horizon-intro-seen", "1"); } catch { /* private mode */ }
    setIntroActive(false);
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setClock(new Date()), 30000);
    return () => window.clearInterval(id);
  }, []);

  const clearSession = useCallback(() => {
    setToken(null);
    setAuthenticated(false);
    setIdentity(null);
    setData(null);
    setMe(null);
    setSelectedIncident(null);
    setTab("Overview");
    setLoginPassword("");
    setNotice("");
    setError("");
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      if (getToken()) {
        try {
          const account = await api<Me>("/me");
          if (!active) return;
          setIdentity(account);
          setMe(account);
          setAuthenticated(true);
        } catch {
          setToken(null);
        }
      }
      if (active) setBooting(false);
    })();
    return () => { active = false; };
  }, []);

  const refresh = useCallback(async () => {
    if (!getToken()) return;
    setLoading(true);
    try {
      const [dashboard, account] = await Promise.all([api<Dashboard>("/dashboard"), api<Me>("/me")]);
      setData(dashboard);
      setMe(account);
      setIdentity((prev) => prev ?? account);
      setError("");
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) clearSession();
      else setError(describeError(err));
    } finally {
      setLoading(false);
    }
  }, [clearSession]);

  useEffect(() => {
    if (authenticated) refresh();
  }, [authenticated, refresh]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [view, authenticated, tab]);

  const signIn = async (e: FormEvent) => {
    e.preventDefault();
    setLoginBusy(true); setLoginError(""); setSignupMessage("");
    try {
      const res = await post("/auth/login", { username: loginUser, password: loginPassword });
      setToken(res.access_token);
      const account: Me = { username: res.username, name: res.name, role: res.role, authority: res.authority, permissions: res.permissions || [] };
      setIdentity(account);
      setMe(account);
      setLoginPassword("");
      setNotice(`Welcome back, ${account.name.split(" ")[0]}. Your ${account.role} workspace is ready.`);
      setAuthenticated(true);
    } catch (err) {
      setLoginError(describeError(err));
    } finally {
      setLoginBusy(false);
    }
  };

  const signUp = async (e: FormEvent) => {
    e.preventDefault();
    setLoginBusy(true); setLoginError(""); setSignupMessage("");
    try {
      await post("/auth/signup", { name: signupName, username: signupUser, password: signupPassword });
      setSignupMessage("Account created. Sign in with your new credentials.");
      setLoginUser(signupUser.toLowerCase());
      setLoginPassword("");
      setAuthMode("signin");
      setSignupName(""); setSignupPassword("");
    } catch (err) {
      setLoginError(describeError(err));
    } finally {
      setLoginBusy(false);
    }
  };

  const signOut = async () => {
    try { await post("/auth/logout", {}); } catch { /* clear locally even if the API is unreachable */ }
    clearSession();
    setView("landing");
  };

  const run = async (fn: () => Promise<any>, success?: string): Promise<any> => {
    setError(""); setNotice("");
    try {
      const result = await fn();
      if (success) setNotice(success);
      await refresh();
      return result ?? true;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) { clearSession(); setView("landing"); }
      else setError(describeError(err));
      return null;
    }
  };

  const openIncident = (id: number) => {
    setTab("Incidents");
    setSelectedIncident(id);
  };

  const openCount = useMemo(() => data?.incidents.filter((i) => !["Resolved", "Closed", "Cancelled"].includes(i.status)).length || 0, [data]);
  const pendingCount = useMemo(() => data?.approvals.filter((a) => a.status === "Pending").length || 0, [data]);

  const introLayer = introActive ? (
    <Suspense fallback={<div className="intro" aria-hidden="true" />}>
      <IntroSequence onDone={finishIntro} />
    </Suspense>
  ) : null;

  if (booting) return <>{introLayer}<BootLoader label="Restoring your session…" /></>;

  if (!authenticated || !identity) {
    if (view === "landing") return <>{introLayer}<Landing onEnter={() => setView("auth")} /></>;
    return (
      <>
      {introLayer}
      <AuthScreen
        loginUser={loginUser} setLoginUser={setLoginUser}
        loginPassword={loginPassword} setLoginPassword={setLoginPassword}
        loginError={loginError} loginBusy={loginBusy}
        signIn={signIn} signUp={signUp}
        authMode={authMode} setAuthMode={(m) => { setAuthMode(m); setLoginError(""); setSignupMessage(""); }}
        signupName={signupName} setSignupName={setSignupName}
        signupUser={signupUser} setSignupUser={setSignupUser}
        signupPassword={signupPassword} setSignupPassword={setSignupPassword}
        signupMessage={signupMessage}
        onBack={() => { setView("landing"); setLoginError(""); setSignupMessage(""); }}
      />
      </>
    );
  }

  const effectiveMe: Me = me || identity;
  const ctx: Ctx | null = data ? { data, me: effectiveMe, refresh, run, onError: setError, onNotice: setNotice } : null;
  const scopeLabel = data?.scope === "all" ? "Campus-wide" : data?.scope === "assigned" ? "Assigned work" : "My requests";

  return (
    <>
    {introLayer}
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-icon"><img src="/horizon-mark.png" alt="" /></span>
          <span className="brand-text"><b>CampusOps <em>Nexus</em></b><small>HORIZON CAMPUS</small></span>
        </div>
        <div className="campus-pill"><span className="pulse" /><span>HORIZON CAMPUS</span><ChevronDown size={14} /></div>
        <div className="nav-label">WORKSPACE · {scopeLabel.toUpperCase()}</div>
        <nav aria-label="Main navigation">
          {NAV.map((n) => (
            <button key={n.name} className={`nav-item ${tab === n.name ? "active" : ""}`} onClick={() => setTab(n.name)} aria-current={tab === n.name ? "page" : undefined}>
              <n.icon size={17} /><span>{n.name}</span>
              {n.name === "Incidents" && openCount > 0 && <em>{openCount}</em>}
              {n.name === "Approvals" && pendingCount > 0 && <em>{pendingCount}</em>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="ai-status"><span className="ai-dot" /><div><b>Operations engine</b><small>Rules-based intake &amp; deterministic controls</small></div></div>
          <div className="profile">
            <div className="avatar">{(effectiveMe.name || "U").split(" ").map((x) => x[0]).join("").slice(0, 2)}</div>
            <div className="profile-text"><b>{effectiveMe.name}</b><small>{effectiveMe.role}</small></div>
            <button className="logout-button" onClick={signOut} title="Sign out" aria-label="Sign out"><LogOut size={16} /></button>
          </div>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="topbar-title">
            <div className="breadcrumb">Campus / <b>{tab}</b></div>
            <h1>{TITLES[tab] || tab}</h1>
          </div>
          <div className="top-actions">
            <div className="authority-chip"><ShieldCheck size={15} /><span>{identity.authority}</span></div>
            <div className="authority-chip" aria-label="Current time">
              <span>{clock.toLocaleDateString([], { day: "2-digit", month: "short" }).toUpperCase()} · {clock.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
            </div>
            <button className="icon-btn" onClick={refresh} title="Refresh data" aria-label="Refresh data"><RefreshCw size={17} className={loading ? "spin" : ""} /></button>
            <button className="icon-btn notification-btn" onClick={() => setTab("Notifications")} title="Notifications" aria-label="Open notifications"><Bell size={17} />{data && data.notifications.length > 0 && <i />}</button>
            <button className="primary-btn" onClick={() => { setTab("Incidents"); setSelectedIncident(null); setIntakeSignal((n) => n + 1); }}><Plus size={16} /> New report</button>
            <button className="icon-btn mobile-logout" onClick={signOut} title="Sign out" aria-label="Sign out"><LogOut size={17} /></button>
          </div>
        </header>

        <div className="content">
          {error && <div className="alert error" role="alert"><AlertTriangle size={17} /><span>{error}</span><button onClick={() => setError("")} aria-label="Dismiss error"><X size={14} /></button></div>}
          {notice && <div className="alert success" role="status"><CheckCircle2 size={17} /><span>{notice}</span><button onClick={() => setNotice("")} aria-label="Dismiss message"><X size={14} /></button></div>}

          {loading && !data ? (
            <div className="loading-panel"><BootLoader label="Gathering the campus picture…" /></div>
          ) : !data || !ctx ? (
            <div className="empty-state">
              <AlertTriangle />
              <h2>Backend not connected</h2>
              <p>Start the FastAPI server on port 8000 (see README), then retry.</p>
              <button className="primary-btn" onClick={refresh}>Retry connection</button>
            </div>
          ) : (
            <div className="tab-stage" key={tab}>
              {tab === "Overview" && <Overview ctx={ctx} onOpenIncident={openIncident} onNavigate={setTab} />}
              {tab === "3D Campus" && (
                <Suspense fallback={<div className="panel loading-panel"><BootLoader label="Loading the 3D campus twin…" /></div>}>
                  <CampusTwin incidents={data.incidents} onOpenIncident={openIncident} />
                </Suspense>
              )}
              {tab === "Incidents" && <Incidents ctx={ctx} selectedId={selectedIncident} setSelectedId={setSelectedIncident} openIntakeSignal={intakeSignal} />}
              {tab === "Intake" && <Intake ctx={ctx} onOpenIncident={openIncident} />}
              {tab === "Staff" && <Resources ctx={ctx} view="staff" />}
              {tab === "Inventory" && <Resources ctx={ctx} view="inventory" />}
              {tab === "Bookings" && <Bookings ctx={ctx} />}
              {tab === "Approvals" && <Approvals ctx={ctx} onOpenIncident={openIncident} />}
              {tab === "Notifications" && <ActivityTab ctx={ctx} />}
              {tab === "Analytics" && <Analytics ctx={ctx} />}
              {tab === "Administration" && <Administration ctx={ctx} />}
            </div>
          )}
        </div>

        <footer>
          <span>Horizon Campus <b>CampusOps Nexus</b> · Fictional campus dataset</span>
          <span><span className="pulse" /> API {data ? "connected" : "offline"} · SQLite persistence · email/webhook {data?.integrations.email === "resend" ? "live" : "outbox only"}</span>
        </footer>
      </main>
    </div>
    </>
  );
}
