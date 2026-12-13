import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import * as jsx from "react/jsx-runtime";
import { findProfanity } from "../lib/chat-moderation/profanity.mjs";
import { requestsIntimateImage } from "../lib/chat-moderation/intimate.mjs";

function load(file, imports = {}) {
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  new Function("require", "exports", outputText)(key => imports[key] ?? {}, exports);
  return exports;
}

const catalogue = load("lib/chat-stickers.ts");
const { CHAT_STICKERS, stickerFromText, stickerText, chatPreviewText } = catalogue;
const { withMessagePreview } = load("lib/community-messages.ts");
const legacy = "Curious kitten sticker\nhttps://ttstickers.pro/en/stickers/F0ABBEE2CA301897";

test("contact previews show only Sticker for either sender and preserve ordinary text and links", () => {
  assert.equal(stickerFromText(legacy).label, "Curious kitten");
  for (const mine of [false, true]) {
    assert.equal(chatPreviewText(legacy, mine), "Sticker");
    for (const text of ["Hello", "Sticker", "Message deleted", "https://example.org/song",
      stickerFromText(legacy).source, legacy + " extra", "Look at this " + legacy, legacy.replace("kitten", "cat")]) {
      assert.equal(stickerFromText(text), undefined);
      assert.equal(chatPreviewText(text, mine), mine ? "You: " + text : text);
    }
  }
});

test("every sticker round-trips, has local artwork and passes the chat draft checks", () => {
  const ids = new Set();
  const sources = new Set();
  for (const sticker of CHAT_STICKERS) {
    const text = stickerText(sticker);
    assert.equal(stickerFromText(text), sticker);
    assert.equal(chatPreviewText(text, true), "Sticker");
    assert.equal(chatPreviewText(text), "Sticker");
    assert.equal(findProfanity(text), null, sticker.id);
    assert.equal(requestsIntimateImage(text), false, sticker.id);
    assert.match(sticker.image, /^\/stickers\/[\w-]+\/[\w-]+\.(png|webp)$/);
    assert.ok(statSync("public" + sticker.image).size > 0);
    if (sticker.audio) assert.ok(statSync("public" + sticker.audio).size > 0);
    ids.add(sticker.id);
    sources.add(new URL(sticker.source).hostname);
  }
  assert.equal(ids.size, CHAT_STICKERS.length);
  assert.ok(sources.size >= 4);
  assert.ok(CHAT_STICKERS.filter(sticker => !sticker.audio).length >= 100);
  assert.ok(CHAT_STICKERS.filter(sticker => sticker.audio).length >= 21);
});

test("a confirmed send updates the right card even without a socket, without overwriting later previews", () => {
  const thread = { id: "contact", unread: 3, updatedAt: "2026-06-02T00:00:00.000Z", lastMessage: null };
  const sent = { conversationId: thread.id, text: legacy, from: "me", createdAt: "2026-06-02T00:01:00.000Z" };
  const updated = withMessagePreview(thread, sent);
  assert.equal(chatPreviewText(updated.lastMessage.text, true), "Sticker");
  assert.equal(updated.lastMessage.from, "me");
  assert.equal(updated.unread, 3);
  const newer = withMessagePreview(updated, { ...sent, from: "friend", text: "Hi", createdAt: "2026-06-02T00:02:00.000Z" });
  assert.equal(newer.lastMessage.text, "Hi");
  assert.equal(withMessagePreview(newer, sent), newer);
  for (const patch of [{ pending: true }, { failed: true }, { deleted: true }, { conversationId: "other" }]) {
    assert.equal(withMessagePreview(thread, { ...sent, ...patch }), thread);
  }
});

// Run the picker's actual event handlers without a browser dependency.
function renderPicker(file, component, props) {
  const values = [];
  let index;
  const hooks = {
    useState(initial) {
      const i = index++;
      return [values[i] ?? initial, next => { values[i] = next; }];
    },
    useRef: () => ({ current: null }), useEffect() {},
  };
  const render = load("components/features/community/" + file + ".tsx", {
    react: hooks, "react/jsx-runtime": jsx, "@/lib/chat-stickers": catalogue,
    "./StickerImage": { StickerImage: "tile" }, "next/image": { default: "img" },
    "@/components/ui/Feedback": { Skeleton: "skeleton" },
  })[component];
  function* walk(node) {
    if (Array.isArray(node)) for (const item of node) yield* walk(item);
    if (node?.props) { yield node; yield* walk(node.props.children); }
  }
  return () => { index = 0; return [...walk(render(props))]; };
}

test("sticker search, sound filters, paging and attachment restrictions work together", () => {
  const render = renderPicker("ChatStickerPicker", "default", { disabled: true, onPick() {} });
  const tiles = () => render().filter(node => node.type === "tile").map(node => node.props);
  const click = name => render().find(node => node.type === "button" && node.props.children === name).props.onClick();
  const search = value => render().find(node => node.type === "input").props.onChange({ target: { value } });
  const first = tiles().length;
  assert.ok(first > 0 && first < CHAT_STICKERS.length);
  assert.ok(tiles().every(tile => tile.disabled));
  click("More stickers");
  assert.ok(tiles().length > first);
  click("Sound");
  assert.equal(tiles().length, first);
  assert.ok(tiles().every(tile => tile.sticker.audio));
  search(" DJ CAT ");
  assert.equal(tiles().length, 0);
  click("Silent");
  assert.deepEqual(tiles().map(tile => tile.sticker.label), ["DJ cat"]);
  search("");
  assert.ok(tiles().every(tile => !tile.sticker.audio));
  click("All");
  assert.ok(tiles().some(tile => tile.sticker.audio));
});

test("both cards have skeletons and a failed image can be retried without sending", () => {
  for (const stickers of [false, true]) {
    const loading = renderPicker("ChatPickerSkeleton", "ChatPickerSkeleton", { stickers })();
    assert.ok(loading.some(node => node.props.role === "status"));
    assert.ok(loading.filter(node => node.type === "skeleton").length > 1);
  }
  const sticker = CHAT_STICKERS.find(item => !item.audio);
  const sent = [];
  const render = renderPicker("StickerImage", "StickerImage", { sticker, onPick: item => sent.push(item) });
  assert.ok(render().some(node => node.type === "skeleton"));
  assert.ok(render()[0].props.disabled);
  render().find(node => node.type === "img").props.onError();
  assert.match(render()[0].props["aria-label"], /Retry/);
  render()[0].props.onClick();
  assert.equal(sent.length, 0);
  render().find(node => node.type === "img").props.onLoad();
  assert.ok(!render().some(node => node.type === "skeleton"));
  assert.ok(!render()[0].props.disabled);
  render()[0].props.onClick();
  assert.deepEqual(sent, [sticker]);
});
