"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowRight, Check, Eye, EyeOff, Mail, Pencil, ShieldCheck, X } from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { ClickButton } from "@/components/ui/ClickButton";
import { Input } from "@/components/ui/Input";
import { ApiError, RateLimitError, requestResetCode, saveResetPassword, verifyResetCode } from "@/lib/api";
import { EMAIL, newPasswordIssue } from "@/lib/auth-fields";
import styles from "./ForgotPasswordDialog.module.css";

type Props = {
  initialEmail: string;
  remember: boolean;
  onClose: () => void;
  onSignInNeeded: (email: string) => void;
};

const steps = {
  email: { index: 1, title: "Forgot password?", submit: "Send code", pending: "Sending code…" },
  code: { index: 2, title: "Check your email", submit: "Verify code", pending: "Verifying…" },
  password: { index: 3, title: "Set a new password", submit: "Save and sign in", pending: "Signing you in…" },
};

function timeLeft(seconds: number) {
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

// One native field supports keyboard editing, password managers and pasting
// the whole code. The visual cells have no independent values or tab stops.
function CodeInput({ value, onChange, invalid }: { value: string; onChange: (value: string) => void; invalid: boolean }) {
  const [cursor, setCursor] = useState(0);
  return (
    <div className={styles.digits} data-invalid={invalid || undefined}>
      {Array.from({ length: 6 }, (_, i) => (
        <span key={i} aria-hidden="true" data-filled={!!value[i] || undefined}
          data-current={i === Math.min(value.length, cursor, 5) || undefined}>{value[i]}</span>
      ))}
      <input type="text" name="code" aria-label="6-digit code" inputMode="numeric" pattern="[0-9]{6}"
        autoComplete="one-time-code" enterKeyHint="go" spellCheck={false} value={value}
        aria-invalid={invalid} aria-describedby={invalid ? "reset-error" : "reset-spam"}
        onSelect={event => setCursor(event.currentTarget.selectionStart ?? value.length)}
        onClick={event => {
          const field = event.currentTarget;
          const rect = field.getBoundingClientRect();
          const index = Math.min(value.length, 5, Math.max(0, Math.floor(6 * (event.clientX - rect.left) / rect.width)));
          field.setSelectionRange(index, Math.min(index + 1, value.length));
          setCursor(index);
        }}
        onPaste={event => {
          const digits = event.clipboardData.getData("text").replace(/\D/g, "");
          if (digits.length === 6) {
            event.preventDefault();
            onChange(digits);
            setCursor(6);
          }
        }}
        onChange={event => {
          const field = event.target;
          const next = field.value.replace(/\D/g, "").slice(0, 6);
          setCursor(Math.min(field.selectionStart ?? next.length, next.length));
          onChange(next);
        }} />
    </div>
  );
}

function PasswordField({ label, name, value, onChange, invalid }: {
  label: string; name: string; value: string; onChange: (value: string) => void; invalid: boolean;
}) {
  const [show, setShow] = useState(false);
  return (
    <div>
      <label htmlFor={name} className={styles.label}>{label}</label>
      <div className={styles.field}>
        <Input id={name} name={name} className="auth-input w-full" type={show ? "text" : "password"}
          autoComplete="new-password" value={value} maxLength={72} aria-invalid={invalid}
          aria-describedby={invalid ? "reset-error" : "reset-description"}
          onChange={event => onChange(event.target.value)} />
        <button type="button" className={styles.reveal} aria-pressed={show}
          aria-label={(show ? "Hide " : "Show ") + label.toLowerCase()} onClick={() => setShow(!show)}>
          {show ? <EyeOff size={17} /> : <Eye size={17} />}
        </button>
      </div>
    </div>
  );
}

export function ForgotPasswordDialog({ initialEmail, remember, onClose, onSignInNeeded }: Props) {
  const { login } = useAuth();
  const dialog = useRef<HTMLDialogElement>(null);
  const operation = useRef<AbortController | null>(null);
  const [step, setStep] = useState<keyof typeof steps>("email");
  const [email, setEmail] = useState(initialEmail);
  const [request, setRequest] = useState({ id: "", email: "", attemptsLeft: 0 });
  const [code, setCode] = useState("");
  const [grant, setGrant] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState<"submit" | "resend" | null>(null);
  const [error, setError] = useState("");
  const [deadline, setDeadline] = useState(0);
  const [retryAt, setRetryAt] = useState(0);
  const [now, setNow] = useState(0);
  const remaining = Math.max(0, Math.ceil((deadline - now) / 1000));
  const resendIn = Math.max(0, Math.ceil((retryAt - now) / 1000));
  const exhausted = step === "code" && request.attemptsLeft === 0;
  const expired = step !== "email" && (remaining === 0 || exhausted);
  const address = email.trim().toLowerCase();
  const resume = step === "email" && request.email === address && request.attemptsLeft > 0 && remaining > 0;
  const coolingDown = (step === "email" || expired) && !resume && resendIn > 0;
  const current = steps[step];

  useEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => {
      operation.current?.abort();
      modal.close();
    };
  }, []);

  useEffect(() => {
    dialog.current?.querySelector<HTMLInputElement>("input:not([type=hidden])")?.focus();
  }, [step, request.id]);

  useEffect(() => {
    if (!deadline && !retryAt) return;
    const tick = () => setNow(Date.now());
    const timer = setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [deadline, retryAt]);

  function editEmail() {
    setStep("email");
    setCode("");
    setGrant("");
    setPassword("");
    setConfirm("");
    setError("");
  }

  function issue(message: string, name: string) {
    setError(message);
    const field = dialog.current?.querySelector<HTMLInputElement>('input[name="' + name + '"]');
    field?.focus();
    if (name === "code") field?.select();
  }

  async function submit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (operation.current) return;
    const send = step === "email" || !event || expired;
    if (resume) {
      setEmail(request.email);
      setError("");
      setStep("code");
      return;
    }
    if (send && (address.length > 254 || !EMAIL.test(address))) return issue("Enter a valid email address.", "email");
    if (send && resendIn) return;
    if (!send && step === "code" && code.length !== 6) return issue("Enter all six digits.", "code");
    if (!send && step === "password") {
      const problem = newPasswordIssue(password);
      if (problem) return issue(problem, "new-password");
      if (confirm !== password) return issue("The passwords don’t match. Please try again.", "confirm-password");
    }

    const controller = new AbortController();
    operation.current = controller;
    setBusy(event ? "submit" : "resend");
    setError("");
    try {
      if (send) {
        const result = await requestResetCode(address, controller.signal);
        const time = Date.now();
        setNow(time);
        setDeadline(time + result.expiresIn * 1000);
        setRetryAt(time + result.retryAfter * 1000);
        setRequest({ id: result.requestId, email: address, attemptsLeft: result.maxAttempts });
        setEmail(address);
        setCode("");
        setGrant("");
        setPassword("");
        setConfirm("");
        setStep("code");
      } else if (step === "code") {
        const result = await verifyResetCode(request.id, code, controller.signal);
        const time = Date.now();
        setNow(time);
        setDeadline(time + result.expiresIn * 1000);
        setGrant(result.resetToken);
        setCode("");
        setStep("password");
      } else {
        await saveResetPassword(request.id, grant, password, controller.signal);
        // Sign in through the regular password endpoint. The reset grant
        // itself cannot be used as a session or a login credential.
        try {
          await login({ identifier: address, password, remember });
          onClose();
        } catch {
          onSignInNeeded(address);
        }
      }
    } catch (cause) {
      if (controller.signal.aborted) return;
      if (cause instanceof RateLimitError) {
        const time = Date.now();
        setNow(time);
        if (send) setRetryAt(time + (cause.retryAfterMs ?? 60_000));
        setError(send ? "Please wait before requesting another code." : cause.message);
      } else if (cause instanceof ApiError && cause.status === 410) {
        setDeadline(0);
      } else if (cause instanceof ApiError && cause.status === 422 && step === "code" && !send) {
        setRequest(previous => ({ ...previous, attemptsLeft: Math.max(0, previous.attemptsLeft - 1) }));
        setCode("");
        setError(cause.message);
        requestAnimationFrame(() => dialog.current?.querySelector<HTMLInputElement>('input[name="code"]')?.focus());
      } else {
        setError(cause instanceof ApiError ? cause.details?.[0]?.message ?? cause.message : "Please try again in a moment.");
      }
    } finally {
      operation.current = null;
      setBusy(null);
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="reset-title" aria-describedby="reset-description" className={styles.dialog}
      onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}
      onClick={event => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <form method="post" onSubmit={submit} noValidate aria-busy={!!busy} className={styles.form}>
        <div className={styles.header}>
          <div className={styles.progress} aria-label={'Step ' + current.index + ' of 3'}>
            {[1, 2, 3].map(i => <span key={i} aria-hidden="true" data-active={i <= current.index || undefined} />)}
            <span className="sr-only">Step {current.index} of 3</span>
          </div>
          <button type="button" className={styles.close} disabled={!!busy} aria-label="Close password reset" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className={styles.heading} key={step}>
          <div className={styles.art} aria-hidden="true">
            <span className={"auth-button-record " + styles.record} />
            {step === "password" ? <ShieldCheck size={33} /> : <Mail size={33} />}
          </div>
          <h2 id="reset-title">{current.title}</h2>
          <div id="reset-description" className={styles.description}>
            {step === "email" && "Enter the email linked to your Zyrava account to get a 6-digit reset code."}
            {step === "code" && <>
              Enter the 6-digit code for
              <div className={styles.address}>
                <strong>{email}</strong>
                <button type="button" disabled={!!busy} onClick={editEmail} aria-label="Change email address"><Pencil size={14} /></button>
              </div>
            </>}
            {step === "password" && "Use at least 8 characters, including a letter and a number."}
          </div>
        </div>
        <fieldset disabled={!!busy} className={styles.controls}>
          {step === "email" && (
            <div>
              <label htmlFor="reset-email" className={styles.label}>Email address</label>
              <Input id="reset-email" className="auth-input w-full" name="email" type="email" value={email}
                placeholder="you@example.com" autoComplete="email" autoCapitalize="none" spellCheck={false}
                maxLength={254} required aria-invalid={!!error} aria-describedby={error ? "reset-error" : undefined}
                onChange={event => { setEmail(event.target.value); setError(""); setRetryAt(0); }} />
            </div>
          )}
          {step === "code" && !expired && (
            <div>
              <CodeInput value={code} onChange={value => { setCode(value); setError(""); }} invalid={!!error} />
              <div className={styles.timers}>
                <span>Expires in {timeLeft(remaining)}</span>
                <button type="button" className={styles.link} onClick={() => void submit()} disabled={!!resendIn}>
                  {busy === "resend" ? "Sending…" : resendIn ? "Resend in " + timeLeft(resendIn) : "Resend code"}
                </button>
              </div>
            </div>
          )}
          {step === "password" && !expired && <>
            <input type="hidden" name="username" autoComplete="username" value={email} />
            <PasswordField label="New password" name="new-password" value={password}
              invalid={!!error && !!newPasswordIssue(password)} onChange={value => { setPassword(value); setError(""); }} />
            <PasswordField label="Confirm password" name="confirm-password" value={confirm}
              invalid={!!error && confirm !== password} onChange={value => { setConfirm(value); setError(""); }} />
          </>}
        </fieldset>
        {expired ? <p className={styles.error} role="alert">
          {exhausted ? "Too many incorrect codes." : "This reset has expired."} Request a new code to continue.
        </p>
          : error && <p id="reset-error" className={styles.error} role="alert">{error}</p>}
        <ClickButton type="submit" loading={busy === "submit"} disabled={!!busy || coolingDown}
          className="auth-submit w-full gap-2 font-bold">
          {busy === "submit" ? (expired ? "Sending code…" : current.pending)
            : coolingDown ? "Try again in " + timeLeft(resendIn)
              : resume ? "Enter code" : expired ? "Send a new code" : current.submit}
          {!busy && (step === "password" && !expired ? <Check size={17} /> : <ArrowRight size={17} />)}
        </ClickButton>
        {step === "code" && <p className={styles.note} id="reset-spam">If you can’t find the email, check your <strong>spam folder</strong>.</p>}
        {step === "password" && <p className={styles.note}>This signs you out on your other devices.</p>}
        {step === "email" && <button type="button" className={styles.link} disabled={!!busy} onClick={onClose}>Back to login</button>}
      </form>
    </dialog>
  );
}
