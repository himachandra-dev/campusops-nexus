import type { FormEvent } from "react";
import { Suspense, lazy } from "react";
import { AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, LockKeyhole } from "lucide-react";
const CinematicScene = lazy(() => import("./CinematicScene"));

export interface LoginProps {
  loginUser: string;
  setLoginUser: (v: string) => void;
  loginPassword: string;
  setLoginPassword: (v: string) => void;
  loginError: string;
  loginBusy: boolean;
  signIn: (e: FormEvent) => void;
  signUp: (e: FormEvent) => void;
  authMode: "signin" | "signup";
  setAuthMode: (v: "signin" | "signup") => void;
  signupName: string;
  setSignupName: (v: string) => void;
  signupUser: string;
  setSignupUser: (v: string) => void;
  signupPassword: string;
  setSignupPassword: (v: string) => void;
  signupMessage: string;
  onBack: () => void;
}

export function AuthScreen(props: LoginProps) {
  const {
    loginUser, setLoginUser, loginPassword, setLoginPassword, loginError, loginBusy, signIn, signUp,
    authMode, setAuthMode, signupName, setSignupName, signupUser, setSignupUser, signupPassword,
    setSignupPassword, signupMessage, onBack,
  } = props;
  const signingUp = authMode === "signup";
  return (
    <div className="login-screen">
      <Suspense fallback={null}>
        <CinematicScene variant="auth" className="auth-scene" />
      </Suspense>
      <section className="login-art">
        <div className="auth-top">
          <button className="auth-back" onClick={onBack}><ArrowLeft size={15} /> Back to home</button>
          <div className="login-brand"><img src="/horizon-mark.png" alt="" /><b>CampusOps <em>Nexus</em></b></div>
        </div>
        <div className="login-message">
          <span className="eyebrow">HORIZON CAMPUS — CAMPUSOPS NEXUS</span>
          <h1>The campus, <em>in your hands.</em></h1>
          <p>Sign in to the operations command centre: incident intake, staff and resources, room scheduling, approvals, SLA analytics and the live 3D campus twin.</p>
          <div className="login-art-domains">
            <span>Complaints</span><span>Facilities</span><span>Rooms</span><span>Stock</span><span>Staff</span><span>Approvals</span>
          </div>
        </div>
        <div className="login-art-foot">HORIZON CAMPUS <span>·</span> FICTIONAL CAMPUS DATASET</div>
      </section>

      <section className="login-form-side">
        <div className="login-form-wrap">
          <span className="eyebrow">{signingUp ? "NEW ACCOUNT" : "SECURE SIGN IN"}</span>
          <h2>{signingUp ? "Create your account." : "Welcome back."}</h2>
          <p className="login-subtitle">{signingUp ? "Register for standard Student / Faculty access." : "Use your campus credentials to enter the operations console."}</p>
          {signingUp ? (
            <form onSubmit={signUp}>
              <label>FULL NAME<input value={signupName} onChange={(e) => setSignupName(e.target.value)} autoComplete="name" required minLength={2} placeholder="Enter your full name" /></label>
              <label>USERNAME<input value={signupUser} onChange={(e) => setSignupUser(e.target.value)} autoComplete="username" required minLength={3} pattern="[A-Za-z0-9_.-]+" placeholder="Choose a username" /></label>
              <label>PASSWORD<input type="password" value={signupPassword} onChange={(e) => setSignupPassword(e.target.value)} autoComplete="new-password" required minLength={8} placeholder="At least 8 characters" /></label>
              {loginError && <div className="login-error" role="alert"><AlertTriangle size={15} />{loginError}</div>}
              <button className="login-submit" type="submit" disabled={loginBusy}>{loginBusy ? "CREATING ACCOUNT…" : "CREATE ACCOUNT"}<ArrowRight size={17} /></button>
              <p className="auth-note">New accounts receive Student / Faculty access. Higher privileges must be assigned by an administrator.</p>
            </form>
          ) : (
            <form onSubmit={signIn}>
              <label>USERNAME<input value={loginUser} onChange={(e) => setLoginUser(e.target.value)} autoComplete="username" required placeholder="Enter your username" /></label>
              <label>PASSWORD<input type="password" value={loginPassword} onChange={(e) => setLoginPassword(e.target.value)} autoComplete="current-password" required placeholder="Enter your password" /></label>
              {loginError && <div className="login-error" role="alert"><AlertTriangle size={15} />{loginError}</div>}
              {signupMessage && <div className="auth-success" role="status"><CheckCircle2 size={15} />{signupMessage}</div>}
              <button className="login-submit" type="submit" disabled={loginBusy}>{loginBusy ? "VERIFYING ACCESS…" : "VERIFY & SIGN IN"}<ArrowRight size={17} /></button>
            </form>
          )}
          <button className="auth-switch" type="button" onClick={() => { setAuthMode(signingUp ? "signin" : "signup"); }}>
            {signingUp ? "Already registered? Sign in" : "New to Horizon Campus? Create an account"}
          </button>
          <div className="login-authority">
            <LockKeyhole size={17} />
            <div><b>Role-based authority</b><small>Permissions and signing authority are determined by your assigned campus role and enforced by the backend.</small></div>
          </div>
          <details className="demo-access">
            <summary>Demo accounts (seeded data)</summary>
            <p>student / student123 · tech / tech123 · manager / manager123</p>
            <p>facilities / facilities123 · procurement / procurement123 · admin / admin123</p>
          </details>
          <div className="login-legal">Protected workspace · Horizon Campus · Fictional campus dataset</div>
        </div>
      </section>
    </div>
  );
}
