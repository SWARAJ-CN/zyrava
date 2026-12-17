"use client";

import { UserFacingError } from "./user-error";

/*
 * Account calls are relative on purpose: next.config proxies them to the API
 * host, which keeps their cookies first-party. Calling the API host directly
 * makes Safari and Firefox drop the CSRF and session cookies, and every
 * sign-in comes back "Invalid or missing CSRF token".
 */

export class ApiError extends UserFacingError {
  readonly status: number;
  readonly details?: Array<{ path: string; message: string }>;

  constructor(message: string, status = 0, details?: Array<{ path: string; message: string }>) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}

export class RateLimitError extends ApiError {
  readonly retryAfterMs?: number;

  constructor(header: string | null) {
    super("Too many attempts. Wait a moment and try again.", 429);
    const value = header?.trim();
    if (!value) return;
    const delay = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
    if (Number.isFinite(delay)) this.retryAfterMs = Math.max(0, delay);
  }
}

export const scanUnavailableNotice = {
  title: "We couldn’t complete the safety check.",
  description: "Your message wasn’t sent. Please try again shortly.",
};

export const safetyMessages = {
  intimate_request: "Requests for nude or intimate photos or videos aren’t allowed in chat.",
  private_details: "Never ask for or share one-time codes, passwords, PINs or payment details in chat.",
  listed_link: "A link matches a domain on a threat list. Remove the link before sending.",
  abuse: "Your message contains inappropriate language. Please edit it before sending.",
  unsafe_code: "Active code and executable markup aren’t allowed in chat.",
  explicit_media: "This upload may show nudity or a bare chest. Please choose another file.",
  scan_unavailable: `${scanUnavailableNotice.title} ${scanUnavailableNotice.description}`,
};

export class ChatSafetyError extends ApiError {
  constructor(readonly reason: keyof typeof safetyMessages) {
    super(safetyMessages[reason], reason === "scan_unavailable" ? 503 : 422);
  }
}

const fieldHints = new Map([
  ["body.name", "Check your name."],
  ["body.email", "Enter a valid email address."],
  ["body.phone", "Enter a valid phone number."],
  ["body.identifier", "Enter your email address or phone number."],
  ["body.password", "Check your password and try again."],
  ["body.currentPassword", "Enter your current password."],
]);

// A proxy challenge can also be returned by the host in front of the API.
// It is neither a CSRF rejection nor a failed login attempt.
function checkGateway(response: Response) {
  if (response.headers.get("cf-mitigated") === "challenge" ||
      (response.status === 429 && response.headers.get("content-type")?.startsWith("text/html"))) {
    throw new ApiError("The account service is busy. Try again shortly.", 503);
  }
}

function requestFailure(path: string, status: number, details?: unknown, retryAfter: string | null = null) {
  const account = path.startsWith("/api/auth/") || path.startsWith("/api/profile");
  if (path === "/api/auth/forgot-password/verify" && status === 422)
    return new ApiError("That code is incorrect or has expired. Check the latest email and try again.", status);
  if (path === "/api/auth/forgot-password/complete" && status === 410)
    return new ApiError("This reset has expired. Request a new code to continue.", status);
  if (path === "/api/auth/forgot-password/request" && status === 503)
    return new ApiError("Reset emails are temporarily unavailable. Please try again later.", status);
  if (status === 422 && account && Array.isArray(details)) {
    const hints = details.slice(0, 6).flatMap((field) => {
      const message = fieldHints.get(field?.path);
      return message ? [{ path: field.path, message }] : [];
    });
    if (hints.length) return new ApiError("Please check the highlighted fields.", status, hints);
  }
  if (status === 401 && path === "/api/auth/login")
    return new ApiError("Check your email or phone number and password.", status);
  if (status === 401 && (path === "/api/auth/social" || path.startsWith("/api/profile")))
    return new ApiError("Please check your password or sign in again.", status);
  if (status === 409 && account)
    return new ApiError("Those details may already be in use. Check them or sign in again.", status);
  if (status === 429) return new RateLimitError(retryAfter);
  if (status === 401) return new ApiError("Your session has expired. Sign in again.", status);
  if (status === 403) return new ApiError("We couldn’t confirm your access. Reload the page and try again.", status);
  if (status === 413) return new ApiError("Try a smaller file or a shorter message.", status);
  if (status === 428) return new ApiError("Enter your existing password to link this sign-in.", status);
  if (path.startsWith("/api/customization/payments"))
    return new ApiError("We couldn’t confirm your payment. Check your payment history before trying again.", status);
  if (status === 404) return new ApiError("This item is no longer available. Refresh and try again.", status);
  if (status === 409) return new ApiError("Something changed. Refresh and try again.", status);
  if (status === 400 || status === 422) return new ApiError("Check your entries and try again.", status);
  if (path.startsWith("/api/media/"))
    return new ApiError("We couldn’t finish the upload. Try again in a moment.", status);
  if (status === 0) return new ApiError("Check your connection and try again.");
  if (account) return new ApiError("We couldn’t access your account. Please try again in a moment.", status);
  return new ApiError("We couldn’t complete that request. Please try again in a moment.", status);
}

export interface ProfileChanges {
  name?: string;
  email?: string;
  currentPassword?: string;
  hidePublicProfile?: boolean;
  hideFromChat?: boolean;
}

export interface AuthUser {
  hidePublicProfile?: boolean;
  hideFromChat?: boolean;
  customization?: import("./customization").AppliedCustomization | null;
  id: string;
  name: string | null;
  avatarUrl?: string | null;
  email: string | null;
  phone: string | null;
  createdAt?: string;
  experience?: "standard" | "brown-burgundy";
}

interface SessionPayload {
  user: AuthUser;
  accessToken: string;
}

/*
 * The access token lives in memory only — never localStorage — so an XSS bug
 * cannot lift a long-lived credential. The durable part is the httpOnly
 * refresh cookie, and CSRF is the double-submit token below.
 */
let accessToken: string | null = null;
let csrfToken: string | null = null;
let csrfInFlight: Promise<string> | null = null;
let refreshInFlight: Promise<SessionPayload | null> | null = null;

export function setAccessToken(token: string | null) {
  accessToken = token;
}

export function getAccessToken() {
  return accessToken;
}

async function requestCsrf(force = false): Promise<string> {
  if (!force && csrfToken) return csrfToken;
  if (!csrfInFlight) {
    csrfInFlight = fetch("/api/auth/csrf", {
      credentials: "include",
      redirect: "error",
      cache: "no-store",
    })
      .catch(() => { throw requestFailure("/api/auth/csrf", 0); })
      .then(async (response) => {
        checkGateway(response);
        const payload = (await response.json().catch(() => null)) as
          | { csrfToken?: string }
          | null;
        if (!response.ok || typeof payload?.csrfToken !== "string" || !payload.csrfToken) {
          throw requestFailure("/api/auth/csrf", response.status, undefined, response.headers.get("Retry-After"));
        }
        csrfToken = payload.csrfToken;
        return csrfToken;
      })
      .finally(() => {
        csrfInFlight = null;
      });
  }
  return csrfInFlight;
}

interface ApiOptions {
  method?: "GET" | "POST";
  body?: unknown;
  signal?: AbortSignal;
  /** Send the bearer token; false for auth bootstrap calls. */
  auth?: boolean;
  /** Internal: prevents an infinite retry loop. */
  retried?: boolean;
}

export async function apiFetch<T>(path: string, options: ApiOptions = {}): Promise<T> {
  options.signal?.throwIfAborted();
  if (!path.startsWith("/api/") || path.includes("\\") || !new URL(path, "https://local.invalid").pathname.startsWith("/api/")) {
    throw requestFailure(path, 400);
  }
  const method = options.method ?? "GET";
  const headers: Record<string, string> = { Accept: "application/json" };

  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  if (method === "POST") headers["X-CSRF-Token"] = await requestCsrf();
  if (options.auth !== false && accessToken) headers.Authorization = `Bearer ${accessToken}`;

  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers,
      signal: options.signal,
      credentials: "include",
      redirect: "error",
      cache: "no-store",
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    options.signal?.throwIfAborted();
    throw requestFailure(path, 0);
  }

  options.signal?.throwIfAborted();
  checkGateway(response);
  // A stale CSRF cookie or an expired access token gets exactly one retry.
  if (!options.retried && (response.status === 403 || response.status === 401)) {
    if (response.status === 403 && method === "POST") {
      await requestCsrf(true);
      return apiFetch<T>(path, { ...options, retried: true });
    }
    if (response.status === 401 && options.auth !== false) {
      const refreshed = await refreshSession();
      if (refreshed) return apiFetch<T>(path, { ...options, retried: true });
      reportSessionExpired();
    }
  }

  if (response.status === 204) return undefined as T;

  const payload = (await response.json().catch(() => null)) as
    | (T & { error?: string; safety?: unknown; details?: Array<{ path: string; message: string }> })
    | null;

  if (!response.ok) {
    const reason = payload?.safety;
    if ((path.startsWith("/api/community/message") || path === "/api/media/complete")
        && typeof reason === "string" && Object.hasOwn(safetyMessages, reason)) {
      throw new ChatSafetyError(reason as keyof typeof safetyMessages);
    }
    throw requestFailure(path, response.status, payload?.details, response.headers.get("Retry-After"));
  }
  if (payload === null || payload.error) throw requestFailure(path, 502);

  return payload as T;
}

/** One shared refresh so React StrictMode's double effect cannot rotate twice. */
export function refreshSession(): Promise<SessionPayload | null> {
  if (!refreshInFlight) {
    const renew = () => apiFetch<SessionPayload>("/api/auth/refresh", { method: "POST", auth: false });
    // Tabs share a rotating HTTP-only cookie. Read it after the preceding tab finishes.
    const request = typeof navigator !== "undefined" && navigator.locks
      ? navigator.locks.request("zyrava-refresh-session", renew)
      : renew();
    refreshInFlight = Promise.resolve(request)
      .then((session) => {
        setAccessToken(session.accessToken);
        return session;
      })
      .catch((error: unknown) => {
        // A throttle or a transient outage only fails this operation. Keep
        // the current token and let the next request try renewal again.
        if (!(error instanceof ApiError) || error.status !== 401) throw error;
        setAccessToken(null);
        return null;
      })
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
}

export interface LoginInput {
  identifier: string;
  password: string;
  remember: boolean;
}

export interface RegisterInput {
  name?: string;
  email?: string;
  phone?: string;
  password: string;
  remember: boolean;
}

export async function loginRequest(input: LoginInput): Promise<AuthUser> {
  const session = await apiFetch<SessionPayload>("/api/auth/login", {
    method: "POST",
    body: input,
    auth: false,
  });
  setAccessToken(session.accessToken);
  return session.user;
}

export function requestResetCode(email: string, signal: AbortSignal) {
  return apiFetch<{ requestId: string; expiresIn: number; retryAfter: number; maxAttempts: number }>("/api/auth/forgot-password/request", {
    method: "POST", auth: false, body: { email }, signal,
  });
}

export function verifyResetCode(requestId: string, code: string, signal: AbortSignal) {
  return apiFetch<{ resetToken: string; expiresIn: number }>("/api/auth/forgot-password/verify", {
    method: "POST", auth: false, body: { requestId, code }, signal,
  });
}

export function saveResetPassword(requestId: string, resetToken: string, password: string, signal: AbortSignal) {
  return apiFetch<void>("/api/auth/forgot-password/complete", {
    method: "POST", auth: false, body: { requestId, resetToken, password }, signal,
  });
}

export async function registerRequest(input: RegisterInput): Promise<AuthUser> {
  const session = await apiFetch<SessionPayload>("/api/auth/register", {
    method: "POST",
    body: input,
    auth: false,
  });
  setAccessToken(session.accessToken);
  return session.user;
}

export interface SocialLoginInput {
  idToken: string;
  remember: boolean;
  currentPassword?: string;
}

export async function socialLoginRequest(input: SocialLoginInput): Promise<AuthUser> {
  const session = await apiFetch<SessionPayload>("/api/auth/social", { method: "POST", body: input, auth: false });
  setAccessToken(session.accessToken);
  return session.user;
}

export async function logoutRequest(): Promise<void> {
  try {
    await apiFetch<void>("/api/auth/logout", { method: "POST" });
  } finally {
    setAccessToken(null);
  }
}

const expiredListeners = new Set<() => void>();
export function subscribeSessionExpired(listener: () => void) {
  expiredListeners.add(listener);
  return () => { expiredListeners.delete(listener); };
}
export function reportSessionExpired() {
  setAccessToken(null);
  expiredListeners.forEach((listener) => listener());
}
