import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

function load(name, fetch, modules) {
  const { outputText } = ts.transpileModule(readFileSync("lib/" + name + ".ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  new Function("exports", "require", "fetch", outputText)(exports, key => modules[key], fetch);
  return exports;
}

const { newPasswordIssue, EMAIL } = load("auth-fields");
const userError = load("user-error");

test("registration and recovery share letter, digit and UTF-8 password limits", () => {
  assert(EMAIL.test("alex@example.test"));
  assert(!EMAIL.test("+919876543210"));
  for (const weak of ["", "short1", "abcdefgh", "12345678", "a1" + "🌏".repeat(18)]) assert(newPasswordIssue(weak));
  for (const valid of ["Zyrava12", "a1" + "x".repeat(70), "a123" + "🌏".repeat(17)]) assert.equal(newPasswordIssue(valid), undefined);
});

test("recovery only posts its own fields, uses CSRF and never sends a current session or a code in a URL", async () => {
  const calls = [];
  const challenge = { requestId: "test-request", expiresIn: 600, retryAfter: 60, maxAttempts: 5 };
  const grant = { resetToken: "test-grant", expiresIn: 300 };
  const fetch = async (path, options) => {
    if (path === "/api/auth/csrf") return Response.json({ csrfToken: "test-csrf" });
    calls.push({ path, ...options, body: JSON.parse(options.body) });
    if (path.endsWith("/request")) return Response.json(challenge, { status: 202 });
    if (path.endsWith("/verify")) return Response.json(grant);
    return new Response(null, { status: 204 });
  };
  const api = load("api", fetch, { "./user-error": userError });
  const controller = new AbortController();
  const email = "alex@example.test";
  const password = "NewPassword39";
  const code = "001234";
  api.setAccessToken("unrelated-session");
  assert.deepEqual(await api.requestResetCode(email, controller.signal), challenge);
  const { requestId } = challenge;
  assert.deepEqual(await api.verifyResetCode(requestId, code, controller.signal), grant);
  const { resetToken } = grant;
  await api.saveResetPassword(requestId, resetToken, password, controller.signal);
  assert.deepEqual(calls.map(x => x.path), ["request", "verify", "complete"].map(step => "/api/auth/forgot-password/" + step));
  assert.deepEqual(calls.map(x => x.body), [{ email }, { requestId, code }, { requestId, resetToken, password }]);
  for (const call of calls) {
    assert.equal(call.method, "POST");
    assert.equal(call.signal, controller.signal);
    assert.equal(call.cache, "no-store");
    assert.equal(call.headers["X-CSRF-Token"], "test-csrf");
    assert.equal(call.headers.Authorization, undefined);
  }
});

test("incorrect codes, expired grants and cooldowns get safe recovery-specific messages", async () => {
  const responses = [422, 410, 429, 503];
  const fetch = async path => path.endsWith("/csrf") ? Response.json({ csrfToken: "test" })
    : Response.json({ error: "private service details" }, { status: responses.shift(), headers: { "Retry-After": "49" } });
  const api = load("api", fetch, { "./user-error": userError });
  const signal = new AbortController().signal;
  await assert.rejects(api.verifyResetCode("test", "999999", signal), /incorrect or has expired/);
  await assert.rejects(api.saveResetPassword("test", "grant", "Example39", signal), /Request a new code/);
  await assert.rejects(api.requestResetCode("alex@example.test", signal), { status: 429, retryAfterMs: 49000 });
  await assert.rejects(api.requestResetCode("alex@example.test", signal), /Reset emails are temporarily unavailable/);
});
