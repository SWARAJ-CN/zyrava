"use client";

import Link from "next/link";
import Image from "next/image";
import { PersonalDedication } from "@/components/PersonalDedication";
import { matchesPersonalWelcome, forgetPersonalWelcome } from "@/lib/personal-welcome";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { ArrowRight, CircleHelp, Eye, EyeOff, Headphones, Mail, Phone, Snowflake } from "lucide-react";
import { ClickButton } from "@/components/ui/ClickButton";
import { Input } from "@/components/ui/Input";
import { useAuth } from "@/components/providers/AuthProvider";
import { useDeferAppUpdate } from "@/components/providers/PwaProvider";
import { ApiError } from "@/lib/api";
import { EMAIL, newPasswordIssue } from "@/lib/auth-fields";
import { openGooglePopup, popupErrorMessage } from "@/lib/firebase-sign-in";
import { GoogleIcon } from "./GoogleIcon";
import { ForgotPasswordDialog } from "./ForgotPasswordDialog";
import { cn } from "@/lib/cn";

type Mode = "login" | "register";
type Method = "email" | "phone";

const PHONE = /^\+?\d{8,15}$/;

function cleanPhone(value: string) {
  return value.replace(/[\s()\-.]/g, "");
}

/** Only same-origin paths may be used as a post-login destination. */
function safeNext(value: string | null): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\") || /[\r\n\t]/.test(value)) return "/";
  return value;
}

function readNextPath() {
  return safeNext(new URLSearchParams(window.location.search).get("next"));
}

function subscribeNextPath(onChange: () => void) {
  window.addEventListener("popstate", onChange);
  return () => window.removeEventListener("popstate", onChange);
}

export function AuthScreen({ mode }: { mode: Mode }) {
  const router = useRouter();
  const { status, login, register, loginSocial, returningPersonalEmail, showXmasUi } = useAuth();
  const isRegister = mode === "register";
  // Preserve the destination on auth links without a server/client mismatch.
  const nextPath = useSyncExternalStore(subscribeNextPath, readNextPath, () => "/");
  const alternateAuthHref = `${isRegister ? "/login" : "/register"}${nextPath !== "/" ? `?next=${encodeURIComponent(nextPath)}` : ""}`;
  const signUpPrompt = "Sign up to start listening";

  const [method, setMethod] = useState<Method>("email");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [identifier, setIdentifier] = useState("");
  const personalWelcome = !isRegister && matchesPersonalWelcome(returningPersonalEmail, identifier);
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [recovering, setRecovering] = useState(false);
  useDeferAppUpdate(busy || recovering || !!(name || email || phone || identifier || password));
  const [linkToken, setLinkToken] = useState<string | null>(null);
  const [capsLock, setCapsLock] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const stageRef = useRef<HTMLElement>(null);

  // Fit the entire mobile form to the area above the keyboard, including when the browser pans it.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const updateViewport = () => {
      const style = stageRef.current?.style;
      if (!style) return;
      stageRef.current?.toggleAttribute("data-compact-auth", viewport.scale === 1 && viewport.height < 550);
      if (viewport.scale !== 1) {
        style.removeProperty("--auth-visible-height");
        style.removeProperty("--auth-visible-top");
        return;
      }
      style.setProperty("--auth-visible-height", `${viewport.height}px`);
      style.setProperty("--auth-visible-top", `${viewport.offsetTop}px`);
    };
    updateViewport();
    viewport.addEventListener("resize", updateViewport);
    viewport.addEventListener("scroll", updateViewport);
    window.addEventListener("resize", updateViewport);
    return () => {
      viewport.removeEventListener("resize", updateViewport);
      viewport.removeEventListener("scroll", updateViewport);
      window.removeEventListener("resize", updateViewport);
    };
  }, []);

  const clearError = (key: string) => {
    setErrors((current) => {
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
    setFormError(null);
  };

  const destination = isRegister ? nextPath : "/";
  useEffect(() => {
    if (status === "authenticated") router.replace(destination);
  }, [status, router, destination]);

  const validate = (): boolean => {
    const next: Record<string, string> = {};

    if (isRegister && name.trim() && name.trim().length < 2) {
      next.name = "Use at least 2 characters.";
    }

    if (isRegister) {
      if (method === "email" && (email.trim().length > 254 || !EMAIL.test(email.trim()))) {
        next.email = "Enter a valid email address.";
      }
      if (method === "phone" && !PHONE.test(cleanPhone(phone))) {
        next.phone = "Use 8–15 digits, optionally starting with +.";
      }
    } else {
      const value = identifier.trim();
      if (value.length > 254 || !(value.includes("@") ? EMAIL.test(value) : PHONE.test(cleanPhone(value)))) {
        next.identifier = "Enter a valid email address or phone number.";
      }
    }

    if (isRegister) {
      const issue = newPasswordIssue(password);
      if (issue) next.password = issue;
    } else if (!password || password.length > 72) {
      next.password = "Enter your password.";
    }

    setErrors(next);
    const invalid = formRef.current?.elements.namedItem(Object.keys(next)[0]);
    if (invalid instanceof HTMLInputElement) invalid.focus();
    return Object.keys(next).length === 0;
  };

  const continueWithGoogle = async () => {
    if (busy || status === "loading") return;
    setBusy(true);
    setFormError(null);
    setErrors({});
    try {
      const idToken = await openGooglePopup();
      try {
        await loginSocial({ idToken, remember });
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 428) throw error;
        setPassword("");
        setShowPassword(false);
        setLinkToken(idToken);
        requestAnimationFrame(() => formRef.current?.querySelector<HTMLInputElement>('[name="password"]')?.focus());
      }
    } catch (error) {
      setFormError(popupErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || status === "loading") return;
    setFormError(null);
    if (linkToken && (!password || password.length > 72)) { setErrors({ password: "Enter your existing Zyrava password." }); return; }
    if (!linkToken && !validate()) return;

    setBusy(true);
    try {
      if (linkToken) {
        await loginSocial({ idToken: linkToken, currentPassword: password, remember });
      } else if (isRegister) {
        await register({
          name: name.trim() || undefined,
          email: method === "email" ? email.trim() : undefined,
          phone: method === "phone" ? cleanPhone(phone) : undefined,
          password,
          remember,
        });
      } else {
        const value = identifier.trim();
        await login({ identifier: value.includes("@") ? value : cleanPhone(value), password, remember });
      }
    } catch (error) {
      if (error instanceof ApiError) {
        setFormError(error.message);
        if (error.details?.length) {
          const mapped: Record<string, string> = {};
          for (const detail of error.details) {
            mapped[detail.path.replace(/^body\./, "")] ??= detail.message;
          }
          setErrors(mapped);
        }
      } else {
        setFormError("Something went wrong. Please try again.");
      }
      requestAnimationFrame(() => errorRef.current?.focus());
    } finally {
      setBusy(false);
    }
  };

  const fieldError = (key: string) =>
    errors[key] ? (
      <span id={`auth-${key}-error`} className="text-xs font-medium text-danger-soft-foreground">{errors[key]}</span>
    ) : null;


  return (
    <main ref={stageRef} data-personal-welcome={personalWelcome || undefined} data-christmas={showXmasUi || undefined}
      className={cn("auth-stage", showXmasUi && "auth-snowfall")}>
      <div className="auth-flowers" aria-hidden="true"><i /><i /><i /><i /></div>
      <section className="auth-card" aria-labelledby="auth-title">
        <div className="auth-content">
          <Link href={"/privacy?from=" + mode + "#why-an-account"} className="auth-account-help">
            <CircleHelp aria-hidden size={15} /> Why do I need an account?
          </Link>
          <div className={cn("auth-art", isRegister && "auth-art-register")}>
            {showXmasUi ? (
              <Image src="/auth/christmas.webp" width={736} height={552} loading="eager"
                alt="Santa drives a purple truck full of presents through the snow" />
            ) : isRegister ? (
              <Image
                src={method === "phone" ? "/auth/register-phone.jpg" : "/auth/register.webp"}
                width={method === "phone" ? 1200 : 735}
                height={method === "phone" ? 1200 : 919}
                alt={method === "phone" ? "A DJ in a green jacket mixing music at a turntable" : "A musician holding golden notes above a saxophone"}
                loading="eager"
              />
            ) : (
              <picture>
                <source media="(prefers-reduced-motion: no-preference)" srcSet="/auth/login-loop.webp" />
                <Image src="/auth/login-still.webp" width={760} height={760} unoptimized loading="eager" alt="An illustrated hand playing a record on a phone" />
              </picture>
            )}
          </div>
          <div className="auth-paper">
            <p className="mb-1 flex flex-wrap items-baseline gap-x-2 text-xs font-semibold text-muted">
              <span>Zyrava · No audio ads</span>
              {isRegister ? <span>{signUpPrompt}</span> : (
                <Link href={alternateAuthHref} className="inline-flex min-h-6 items-center text-brand underline underline-offset-2">
                  {signUpPrompt}
                </Link>
              )}
            </p>
            <h1 id="auth-title" className="text-[2rem] font-bold leading-tight tracking-[-0.045em]">
              {isRegister ? "Sign up" : personalWelcome ? "Welcome back, Vimitha" : "Login"}
            </h1>
            {personalWelcome && <p className="mt-1 text-sm text-muted">Your music is waiting, Baava.</p>}
            {personalWelcome ? (
              <button type="button" onClick={() => { forgetPersonalWelcome(); setIdentifier(""); }} className="mt-3 text-xs text-muted underline underline-offset-4 hover:text-foreground">
                Use another account
              </button>
            ) : null}

            <form id="auth-form" method="post" ref={formRef} onSubmit={submit} noValidate aria-busy={busy} className="mt-4">
              <fieldset disabled={busy} className="flex min-w-0 flex-col gap-3 border-0 p-0 disabled:opacity-70">
                <legend className="sr-only">{isRegister ? "Create account" : "Login"} details</legend>
                {linkToken ? (
                  <div className="text-sm text-muted">
                    <p>Enter your existing Zyrava password to link Google and keep your library.</p>
                    <button type="button" className="mt-1 underline" onClick={() => { setLinkToken(null); setPassword(""); setErrors({}); setFormError(null); }}>Use another sign-in method</button>
                  </div>
                ) : isRegister ? (
                  <>
                    <div role="group" aria-label="Registration method" data-method={method}
                      className="auth-methods grid grid-cols-2 gap-1 rounded-xl border border-separator bg-surface p-1">
                      {(["email", "phone"] as const).map((option) => (
                        <button
                          key={option}
                          type="button"
                          aria-pressed={method === option}
                          onClick={() => {
                            setMethod(option);
                            setErrors({});
                          }}
                          className={cn(
                            "relative row-start-1 flex min-h-11 items-center justify-center gap-2 rounded-lg text-sm font-semibold motion-safe:transition-colors",
                            option === "email" ? "col-start-1" : "col-start-2",
                            method === option
                              ? "text-accent-foreground"
                              : "text-muted hover:text-foreground"
                          )}
                        >
                          {option === "email" ? <Mail className="size-3.5" /> : <Phone className="size-3.5" />}
                          {option === "email" ? "Email" : "Phone"}
                        </button>
                      ))}
                    </div>

                    <label className="flex flex-col gap-1.5">
                      <span className="sr-only">
                        Name <span className="normal-case tracking-normal text-faint-foreground">(optional)</span>
                      </span>
                      <div className="relative">
                        <Input
                          type="text"
                          value={name}
                          onChange={(event) => { setName(event.target.value); clearError("name"); }}
                          autoComplete="name"
                          maxLength={80}
                          placeholder="Name (optional)"
                          className="auth-input w-full"
                          name="name"
                          aria-describedby={errors.name ? "auth-name-error" : undefined}
                          aria-invalid={Boolean(errors.name)}
                        />
                      </div>
                      {fieldError("name")}
                    </label>

                    {method === "email" ? (
                      <label className="flex flex-col gap-1.5">
                        <span className="sr-only">
                          Email
                        </span>
                        <div className="relative">
                          <Input
                            type="email"
                            value={email}
                            onChange={(event) => { setEmail(event.target.value); clearError("email"); }}
                            autoComplete="email"
                            maxLength={254}
                            inputMode="email"
                            placeholder="Email address"
                            className="auth-input w-full"
                            name="email"
                          aria-describedby={errors.email ? "auth-email-error" : undefined}
                          aria-invalid={Boolean(errors.email)}
                          />
                        </div>
                        {fieldError("email")}
                      </label>
                    ) : (
                      <label className="flex flex-col gap-1.5">
                        <span className="sr-only">
                          Phone number
                        </span>
                        <div className="relative">
                          <Input
                            type="tel"
                            value={phone}
                            onChange={(event) => { setPhone(event.target.value); clearError("phone"); }}
                            autoComplete="tel"
                            inputMode="tel"
                            placeholder="Phone number (+country code)"
                            className="auth-input w-full"
                            name="phone"
                          aria-describedby={errors.phone ? "auth-phone-error" : undefined}
                          aria-invalid={Boolean(errors.phone)}
                          />
                        </div>
                        {fieldError("phone")}
                      </label>
                    )}
                  </>
                ) : (
                  <label className="flex flex-col gap-1.5">
                    <span className="sr-only">
                      Email or phone
                    </span>
                    <div className="relative">
                      <Input
                        type="text"
                        value={identifier}
                        onChange={(event) => { setIdentifier(event.target.value); clearError("identifier"); }}
                        autoComplete="username"
                        maxLength={254}
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        enterKeyHint="next"
                        placeholder="Email or phone"
                        className="auth-input w-full"
                        name="identifier"
                          aria-describedby={errors.identifier ? "auth-identifier-error" : undefined}
                          aria-invalid={Boolean(errors.identifier)}
                      />
                    </div>
                    {fieldError("identifier")}
                  </label>
                )}

                <label className="flex flex-col gap-1.5">
                  <span className="sr-only">
                    Password
                  </span>
                  <div className="relative">
                    <Input
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(event) => { setPassword(event.target.value); clearError("password"); }}
                      autoComplete={isRegister && !linkToken ? "new-password" : "current-password"}
                      enterKeyHint="go"
                      onKeyDown={(event) => setCapsLock(event.getModifierState("CapsLock"))}
                      onKeyUp={(event) => setCapsLock(event.getModifierState("CapsLock"))}
                      onBlur={() => setCapsLock(false)}
                      placeholder={isRegister && !linkToken ? "Password (at least 8 characters)" : "Password"}
                      className="auth-input w-full pe-12!"
                      name="password"
                          aria-describedby={errors.password ? "auth-password-error" : undefined}
                          aria-invalid={Boolean(errors.password)}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((visible) => !visible)}
                      title={showPassword ? "Hide password" : "Show password"}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      aria-pressed={showPassword}
                      className="absolute end-1 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-lg text-muted transition-colors hover:bg-surface-secondary hover:text-foreground"
                    >
                      {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </button>
                  </div>
                  {fieldError("password")}
                  {capsLock ? <span role="status" className="text-xs text-warning">Caps Lock is on.</span> : null}
                </label>

                <div className="grid gap-1">
                  <div className="flex items-center justify-between gap-2">
                    <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 text-xs">
                      <input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)}
                        className="size-4 shrink-0 accent-brand" />
                      Remember me
                    </label>
                    {!isRegister && !linkToken && (
                      <button type="button" aria-haspopup="dialog" onClick={() => setRecovering(true)}
                        className="min-h-9 rounded text-xs font-semibold text-brand underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-accent">
                        Forgot password?
                      </button>
                    )}
                  </div>
                  {!linkToken && (
                    <button type="button"
                      disabled={busy || status === "loading"} onClick={() => void continueWithGoogle()}
                      className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-separator bg-surface px-4 text-sm font-semibold transition-colors hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-accent">
                      <GoogleIcon /> Continue with Google
                    </button>
                  )}
                </div>
              </fieldset>

              {formError ? (
                <p
                  ref={errorRef}
                  tabIndex={-1}
                  role="alert"
                  className="mt-4 rounded-lg border border-danger/30 bg-danger-soft px-3 py-2 text-xs font-medium text-danger-soft-foreground"
                >
                  {formError}
                </p>
              ) : null}

            </form>

            {isRegister && <p className="mt-2 flex flex-wrap items-center justify-center gap-x-1.5 text-xs text-muted">
              Already have an account?{" "}
              <Link
                href={alternateAuthHref}
                className="inline-flex min-h-11 items-center font-semibold text-brand underline-offset-4 hover:underline"
              >
                Sign in
              </Link>
            </p>}
            {personalWelcome && <PersonalDedication className="pt-2 text-xs" />}
          </div>
        </div>
        <div className="auth-actions">
          <ClickButton form="auth-form" type="submit" loading={busy} disabled={status === "loading"} className="auth-submit w-full font-bold">
            <span aria-hidden="true" className={cn("auth-button-art", !showXmasUi && !isRegister && "auth-button-record")}>
              {showXmasUi ? <Snowflake size={21} /> : isRegister && <Headphones size={21} strokeWidth={2.25} />}
            </span>
            <span>{busy ? (personalWelcome ? "One moment, Baava…" : "Signing you in…") : status === "loading" ? "Checking your session…" : linkToken ? "Link account" : isRegister ? "Create account" : "Login"}</span>
            <ArrowRight aria-hidden="true" className="auth-button-arrow" size={18} />
          </ClickButton>
        </div>
        {recovering && !isRegister && (
          <ForgotPasswordDialog
            initialEmail={EMAIL.test(identifier.trim()) ? identifier.trim() : ""}
            remember={remember}
            onClose={() => setRecovering(false)}
            onSignInNeeded={address => {
              setRecovering(false);
              setIdentifier(address);
              setPassword("");
              setShowPassword(false);
              setErrors({});
              setFormError("Password saved. Sign in with your new password.");
              requestAnimationFrame(() => formRef.current?.querySelector<HTMLInputElement>('[name="password"]')?.focus());
            }}
          />
        )}
      </section>
    </main>
  );
}
