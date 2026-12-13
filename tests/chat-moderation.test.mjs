import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import ts from "typescript";
import * as jsx from "react/jsx-runtime";
import * as profanity from "../lib/chat-moderation/profanity.mjs";
import * as intimate from "../lib/chat-moderation/intimate.mjs";
import { termsByLanguage } from "../lib/chat-moderation/profanity-terms.mjs";

function load(file, imports = {}) {
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  new Function("require", "exports", outputText)(key => imports[key] ?? {}, exports);
  return exports;
}
const api = load("lib/api.ts", { "./user-error": load("lib/user-error.ts") });
const drafts = load("lib/chat-drafts.ts", {
  "./api": api, "./chat-moderation/profanity.mjs": profanity, "./chat-moderation/intimate.mjs": intimate,
});

test("browser snapshot matches the server checkout", {
  skip: !existsSync("../zyrava-server/src/moderation/profanity.js"),
}, () => execFileSync(process.execPath, ["scripts/sync-chat-moderation.mjs", "--check"]));

test("browser checks every language and preserves context for innocent sentences", () => {
  for (const [language, terms] of Object.entries(termsByLanguage)) {
    for (const term of terms.trim().split(/\s+/u)) {
      assert.ok(drafts.reviewDraft(term.replaceAll("-", " ")), language + " " + term);
    }
  }
  for (const text of ["Put a song on", "I love classical music", "പാട്ട് കേൾക്കാം", "No, I will not send nudes", "MYR 30", "A kiss 👩‍❤️‍👩"]) {
    assert.equal(drafts.reviewDraft(text), null);
  }
});

// Exercise the actual component event handlers without a browser dependency.
function composer(draft, rejection, editing = false, editFailure) {
  const writes = [], changes = [], toasts = [];
  let closed = false;
  let selection;
  const originalText = "original text";
  const field = { focus() {}, setSelectionRange(start, end) { selection = draft.slice(start, end); } };
  const hooks = {
    useState(initial) {
      if (editing && initial === "actions") return ["edit", () => {}];
      if (editing && initial === originalText) return [draft, () => {}];
      return [typeof initial === "function" ? initial() : initial, () => {}];
    },
    useRef: () => ({ current: field }), useMemo: factory => factory(), useEffect() {}, useLayoutEffect() {}, useCallback: fn => fn,
  };
  const imports = {
    react: hooks, "react/jsx-runtime": jsx, "next/dynamic": { default: () => null },
    "@heroui/react": { TextArea: "textarea", Menu: { Item: "item" } }, "@/lib/chat-drafts": drafts,
    "@/lib/api": api, "@/components/providers/ToastProvider": { useToast: () => ({ toast: input => toasts.push(input) }) },
    "@/components/providers/AuthProvider": { useAuth: () => ({}) }, "@/lib/community": { MAX_CHAT_MESSAGE: 2000, CHAT_EDIT_WINDOW: 1200000 },
  };
  const root = editing ? load("components/features/community/ChatActions.tsx", imports).MessageActions({
    message: { text: originalText, mine: true, createdAt: new Date().toISOString() },
    onChange: async action => { writes.push(action); if (editFailure) throw editFailure; },
    onClose() { closed = true; },
  }) : load("components/features/community/MessageComposer.tsx", imports).MessageComposer({
    draft, rejection, name: "Listener", onSend: value => { writes.push(value); return true; },
    setDraft: value => changes.push(value), onStopTyping() {}, onTyping() {},
  });
  function* walk(tree) {
    if (Array.isArray(tree)) for (const el of tree) yield* walk(el);
    if (tree?.props) { yield tree; yield* walk(tree.props.children); }
  }
  const nodes = [...walk(root)];
  const input = nodes.find(node => node.type === "textarea").props;
  const send = nodes.find(node => editing ? node.props.children === "Save changes" : node.props["aria-label"] === "Send message").props;
  return { input, send, writes, changes, toasts, closed: () => closed, selection: () => selection,
    enter: (shiftKey = false, isComposing = false) => input.onKeyDown({ key: "Enter", shiftKey, nativeEvent: { isComposing }, preventDefault() {} }) };
}

test("live errors, selection, Enter, button, edits and late server blocks keep the draft", () => {
  for (const text of ["hey f.u.c.k!", "hey can you share your nude pic", "പോടാ മൈരേ", "server-only block"]) {
    const c = composer(text, text === "server-only block" ? "Please edit your message" : undefined);
    assert.equal(c.input["aria-invalid"], true);
    assert.equal(c.input["aria-describedby"], "chat-language-warning");
    c.enter();
    c.send.onClick();
    assert.deepEqual(c.writes, []);
    assert.deepEqual(c.changes, []);
    if (text.startsWith("hey f.")) assert.equal(c.selection(), "f.u.c.k");
  }
  const edit = composer("SH!T", undefined, true);
  assert.equal(edit.send.disabled, true);
  edit.send.onClick();
  assert.deepEqual(edit.writes, []);
});

test("an unavailable safety check shows a progress toast and leaves the edit open", async () => {
  const failure = new api.ChatSafetyError("scan_unavailable");
  const edit = composer("updated text", undefined, true, failure);
  assert.equal(edit.send.disabled, false);
  edit.send.onClick();
  await Promise.resolve();
  assert.equal(edit.closed(), false);
  assert.equal(edit.toasts.length, 1);
  const [toast] = edit.toasts;
  assert.equal(toast.variant, "error");
  assert.equal(toast.showProgress, true);
  assert.equal(toast.title + " " + toast.description, failure.message);
});

test("clean text can be sent unchanged, Shift+Enter and IME confirmation do not submit", () => {
  const c = composer("മലയാളം 🎶 ＡＢＣ");
  c.enter(true);
  c.enter(false, true);
  assert.deepEqual(c.writes, []);
  c.enter();
  assert.deepEqual(c.writes, ["മലയാളം 🎶 ＡＢＣ"]);
  assert.deepEqual(c.changes, [""]);
});

test("a late server rejection never overwrites a newer draft or crosses accounts or threads", () => {
  let state = drafts.updateDraft({}, "a:1", "newer text");
  state = drafts.updateDraft(state, "a:1", "original", "Please edit");
  state = drafts.updateDraft(state, "b:1", "different account");
  state = drafts.updateDraft(state, "a:2", "different chat");
  assert.equal(state["a:1"][0].text, "newer text");
  state = drafts.updateDraft(state, "a:1", "");
  assert.deepEqual(state["a:1"][0], { text: "original", notice: "Please edit" });
  state = drafts.updateDraft(state, "a:1", "fixed");
  assert.equal(state["a:1"][0].notice, undefined);
  assert.equal(state["a:2"][0].text, "different chat");
  assert.equal(state["b:1"][0].text, "different account");
});
