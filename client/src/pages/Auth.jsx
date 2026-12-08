import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { COLLEGE_DOMAIN, usnError } from "../data";
import { useStore } from "../store";

export default function Auth({ mode }) {
  if (mode === "reset") return <ResetPassword />;
  return <CredentialForm mode={mode} />;
}

function CredentialForm({ mode }) {
  const isRegister = mode === "register";
  const { user, login, register, showToast } = useStore();
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.state?.from || "/dashboard";
  const [form, setForm] = useState({ name: "", email: "", usn: "", password: "" });
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  if (user) return <Navigate to={from} replace />;

  function update(key, value) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function submit(event) {
    event.preventDefault();
    const fields = event.currentTarget.elements;
    const email = fields.email.value.trim().toLowerCase();
    const usn = (fields.usn?.value || form.usn).trim().toUpperCase();
    const name = (fields.name?.value || form.name).trim();
    const password = fields.password.value;
    setForm({ name, email, usn, password });
    if (isRegister && name.length < 2) return setError("Enter your full name.");
    if (!email.endsWith(COLLEGE_DOMAIN)) return setError(`Use your college email ending in ${COLLEGE_DOMAIN}.`);
    if (isRegister && usnError(usn)) return setError(usnError(usn));
    if (password.length < 6) return setError("Password must be at least 6 characters.");

    setError("");
    setPending(true);
    try {
      if (isRegister) await register({ name, email, usn, password });
      else await login({ email, password });
      showToast(isRegister ? "Account created. Welcome to BorrowBox!" : "Logged in.");
      navigate(from, { replace: true });
    } catch (err) {
      setError(err.message);
      setPending(false);
    }
  }

  return (
    <section className="container page auth-page">
      <form className="card auth-card" onSubmit={submit} noValidate>
        <h1>{isRegister ? "Create your account" : "Welcome back"}</h1>
        <p className="muted">
          {isRegister ? "Only students with a college email can join." : "Log in with your college email."}
        </p>
        {isRegister && (
          <label className="field">
            <span>Full name</span>
            <input name="name" value={form.name} autoComplete="name" onChange={(event) => update("name", event.target.value)} />
          </label>
        )}
        <label className="field">
          <span>College email</span>
          <input
            name="email"
            type="email"
            value={form.email}
            autoComplete="username"
            placeholder={`you${COLLEGE_DOMAIN}`}
            onChange={(event) => update("email", event.target.value)}
          />
        </label>
        {isRegister && (
          <label className="field">
            <span>USN</span>
            <input name="usn" value={form.usn} placeholder="1BM25CS001" autoComplete="off" onChange={(event) => update("usn", event.target.value)} />
          </label>
        )}
        <label className="field">
          <span>Password</span>
          <input
            name="password"
            type="password"
            value={form.password}
            autoComplete={isRegister ? "new-password" : "current-password"}
            onChange={(event) => update("password", event.target.value)}
          />
        </label>
        {error && <p className="form-error">{error}</p>}
        <button type="submit" className="btn btn-primary block" disabled={pending}>
          {pending ? "Please wait…" : isRegister ? "Register" : "Log in"}
        </button>
        {!isRegister && (
          <p className="muted small center">
            <Link to="/forgot" className="text-link">Forgot password?</Link>
          </p>
        )}
        <p className="muted small center">
          {isRegister ? "Already have an account? " : "New here? "}
          <Link to={isRegister ? "/login" : "/register"} state={location.state} className="text-link">
            {isRegister ? "Log in" : "Create an account"}
          </Link>
        </p>
      </form>
    </section>
  );
}

function ResetPassword() {
  const { user, requestResetCode, resetPassword, showToast } = useStore();
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.state?.from || "/dashboard";
  const [step, setStep] = useState("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [demoCode, setDemoCode] = useState("");
  const [info, setInfo] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  if (user) return <Navigate to={from} replace />;

  async function sendCode(event) {
    event?.preventDefault();
    const nextEmail = email.trim().toLowerCase();
    setEmail(nextEmail);
    if (!nextEmail.endsWith(COLLEGE_DOMAIN)) {
      setError(`Use your college email ending in ${COLLEGE_DOMAIN}.`);
      return;
    }
    setError("");
    setPending(true);
    try {
      const result = await requestResetCode({ email: nextEmail });
      setInfo(result.message);
      setDemoCode((current) => result.demoCode || current);
      setStep("code");
    } catch (err) {
      setError(err.message);
    } finally {
      setPending(false);
    }
  }

  async function updatePassword(event) {
    event.preventDefault();
    const nextCode = code.trim();
    if (!/^\d{6}$/.test(nextCode)) return setError("Enter the 6-digit code from your email.");
    if (password.length < 6) return setError("Password must be at least 6 characters.");
    if (password !== confirm) return setError("Those passwords don't match.");
    setError("");
    setPending(true);
    try {
      const result = await resetPassword({ email, code: nextCode, password });
      showToast(result.message || "Password updated. Log in with your new password.");
      navigate("/login", { replace: true });
    } catch (err) {
      setError(err.message);
      setPending(false);
    }
  }

  function useAnotherEmail() {
    setStep("email");
    setCode("");
    setPassword("");
    setConfirm("");
    setDemoCode("");
    setInfo("");
    setError("");
  }

  return (
    <section className="container page auth-page">
      <form className="card auth-card" onSubmit={step === "email" ? sendCode : updatePassword} noValidate>
        <h1>Set a new password</h1>
        <p className="muted">
          {step === "email"
            ? "Enter your college email. We'll send a 6-digit code that expires in 10 minutes."
            : `Enter the code sent to ${email}, then choose a new password.`}
        </p>
        {step === "email" ? (
          <label className="field">
            <span>College email</span>
            <input
              name="email"
              type="email"
              value={email}
              autoComplete="username"
              placeholder={`you${COLLEGE_DOMAIN}`}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
        ) : (
          <>
            {demoCode && (
              <p className="reset-note">
                Email is not configured on this computer, so your code is <strong>{demoCode}</strong>. It is also in the server log. This line disappears once SMTP is set.
              </p>
            )}
            {info && !demoCode && <p className="muted small">{info}</p>}
            <label className="field">
              <span>6-digit code</span>
              <input
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                placeholder="000000"
                onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
              />
            </label>
            <label className="field">
              <span>New password</span>
              <input
                name="password"
                type="password"
                value={password}
                autoComplete="new-password"
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>
            <label className="field">
              <span>Confirm password</span>
              <input
                name="confirm"
                type="password"
                value={confirm}
                autoComplete="new-password"
                onChange={(event) => setConfirm(event.target.value)}
              />
            </label>
          </>
        )}
        {error && <p className="form-error">{error}</p>}
        <button type="submit" className="btn btn-primary block" disabled={pending}>
          {pending ? "Please wait…" : step === "email" ? "Send code" : "Update password"}
        </button>
        {step === "code" && (
          <p className="auth-links muted small">
            <button type="button" className="text-link" onClick={sendCode} disabled={pending}>
              Resend code
            </button>
            <button type="button" className="text-link" onClick={useAnotherEmail} disabled={pending}>
              Use another email
            </button>
          </p>
        )}
        <p className="muted small center">
          Remembered it? <Link to="/login" className="text-link">Log in</Link>
        </p>
      </form>
    </section>
  );
}
