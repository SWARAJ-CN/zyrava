import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const id = '1'.repeat(24);
const grant = { uploadId: id, url: 'https://upload.invalid', fields: {} };
const approved = { attachment: { id, kind: 'video', url: 'https://delivery.invalid' } };
const video = new File(['video'], 'concert.mp4', { type: 'video/mp4' });
const response = (status, body, delay) => Response.json(body, {
  status, headers: delay == null ? {} : { 'Retry-After': String(delay) },
});
const limited = delay => response(429, { error: 'private diagnostics' }, delay);
const pending = ms => response(202, { scanning: true, retryAfterMs: ms });
const source = name => ts.transpileModule(fs.readFileSync('lib/' + name + '.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const modules = new Map(['user-error', 'api', 'media', 'community', 'community-messages'].map(name => [name, source(name)]));
const settle = () => new Promise(resolve => setImmediate(resolve));

function fixture({ routes = {}, transfers = [], onDelay } = {}) {
  const calls = [], chunks = [], waits = [], waiting = [], progress = [];
  const resume = {};
  const controller = new AbortController();
  const fetch = async (path, options) => {
    if (path === '/api/auth/csrf') return response(200, { csrfToken: 'fixture' });
    const action = path.split('/').at(-1);
    calls.push({ action, body: options.body && JSON.parse(options.body) });
    const next = routes[action]?.shift();
    if (next instanceof Error) throw next;
    if (typeof next === 'function') return next(options);
    return next ?? response(200, action === 'complete' ? approved : grant);
  };
  class Transfer {
    upload = {};
    headers = {};
    open(method, url) { assert.equal(method, 'POST'); assert.equal(url, grant.url); }
    setRequestHeader(key, value) { this.headers[key] = value; }
    getResponseHeader() { return '3'; }
    send(form) {
      chunks.push({ headers: this.headers, bytes: form.get('file').size });
      this.status = transfers.shift() ?? 200;
      this.onload();
      this.onloadend();
    }
  }
  // Simulate elapsed time, including aborts during a wait, without sleeping.
  const delay = (callback, ms) => {
    waits.push(ms);
    const timer = { canceled: false };
    queueMicrotask(() => {
      onDelay?.(controller);
      if (!timer.canceled) callback();
    });
    return timer;
  };
  const loaded = {};
  const load = name => {
    if (loaded[name]) return loaded[name];
    const exports = loaded[name] = {};
    new Function('exports', 'require', 'fetch', 'XMLHttpRequest', 'setTimeout', 'clearTimeout', modules.get(name))(
      exports, path => load(path.replace(/^(@\/lib|\.)\//, '')), fetch, Transfer, delay, timer => { timer.canceled = true; },
    );
    return exports;
  };
  const media = load('media');
  const options = { purpose: 'chat', conversation: 'thread', signal: controller.signal, resume,
    onProgress: value => progress.push(value), onWaiting: value => waiting.push(value) };
  return { calls, chunks, waits, waiting, progress, resume, controller, options, media, api: load('api'), load,
    upload: (file = video) => media.uploadMedia(file, options) };
}

test('opening chat reads one inbox and only falls back for a server without that route', async () => {
  const inbox = {
    conversations: [{ id: 'thread', unread: 2 }], requests: { incoming: [], outgoing: [] },
    summary: { unread: 2, requests: 0, online: 5 },
  };
  const updated = fixture({ routes: { inbox: [response(200, inbox)] } });
  assert.deepEqual(await updated.load('community').fetchInbox(), inbox);
  assert.deepEqual(updated.calls.map(call => call.action), ['inbox']);

  const older = fixture({ routes: {
    inbox: [response(404, {})], conversations: [response(200, { conversations: inbox.conversations })],
    requests: [response(200, inbox.requests)], summary: [response(200, inbox.summary)],
  } });
  assert.deepEqual(await older.load('community').fetchInbox(), inbox);
  const denied = fixture({ routes: { inbox: [response(403, {})] } });
  await assert.rejects(denied.load('community').fetchInbox(), { status: 403 });
  assert.equal(denied.calls.length, 1);
});

test('a slow video waits between checks and honors throttling without a second upload', async () => {
  const f = fixture({ routes: {
    sign: [limited(4)], complete: [pending(0), pending(3500), limited(18), response(504, {}), pending()],
  } });
  assert.deepEqual(await f.upload(), approved.attachment);
  assert.deepEqual(f.waits, [4000, 2000, 3500, 18000, 2000, 2000]);
  assert.equal(f.chunks.length, 1);
  assert.equal(f.calls.filter(x => x.action === 'sign').length, 2);
  assert.equal(f.calls.filter(x => x.action === 'complete' && x.body.uploadId === id).length, 6);
  assert.ok(!f.calls.some(x => x.action === 'discard'));
  assert.equal(f.progress.at(-1), 100);
  assert.equal(f.waiting.at(-1), false);
});

test('a throttled chunk retries the same range with the same upload ID', async () => {
  const f = fixture({ transfers: [200, 429, 200] });
  const size = 16 * 1024 ** 2;
  await f.upload(new File([new Uint8Array(size + 7)], 'clip.mp4', { type: 'video/mp4' }));
  assert.deepEqual(f.waits, [3000]);
  assert.deepEqual(f.chunks.map(chunk => chunk.bytes), [size, 7, 7]);
  assert.deepEqual(f.chunks[1], f.chunks[2]);
  assert.equal(f.chunks[2].headers['X-Unique-Upload-Id'], id);
  assert.equal(f.chunks[2].headers['Content-Range'], `bytes ${size}-${size + 6}/${size + 7}`);
});

test('persistent throttling stops automatically and manual retry rechecks the accepted file', async () => {
  const f = fixture({ routes: { complete: Array.from({ length: 4 }, () => limited()) } });
  await assert.rejects(f.upload(), /finish the safety check/);
  assert.equal(f.resume.uploadId, id);
  assert.deepEqual(f.waits, [5000, 15000, 45000]);
  assert.deepEqual(await f.upload(), approved.attachment);
  assert.equal(f.resume.uploadId, undefined);
  assert.equal(f.chunks.length, 1);
  assert.equal(f.calls.filter(x => x.action === 'sign').length, 1);
  assert.ok(!f.calls.some(x => x.action === 'discard'));
});

test('cancel during a cooldown or pending check releases the upload with no later poll', async () => {
  for (const first of [limited(15), pending()]) {
    const f = fixture({ routes: { complete: [first] }, onDelay: controller => controller.abort() });
    await assert.rejects(f.upload(), { name: 'AbortError' });
    await settle();
    assert.deepEqual(f.calls.map(call => call.action), ['sign', 'complete', 'discard']);
    assert.equal(f.resume.uploadId, undefined);
    assert.ok(!f.progress.includes(100));
  }
});

test('a safety rejection or failed scanner cannot turn into an automatic approval', async () => {
  for (const [status, safety] of [[422, 'explicit_media'], [503, 'scan_unavailable']]) {
    const f = fixture({ routes: { complete: [response(status, { safety })] } });
    await assert.rejects(f.upload(), error => error instanceof f.api.ChatSafetyError && error.reason === safety);
    await settle();
    assert.deepEqual(f.calls.map(x => x.action), ['sign', 'complete', 'discard']);
    assert.equal(f.resume.uploadId, undefined);
    assert.deepEqual(f.waits, []);
  }
});

test('an interrupted status request is safe to repeat, a failed grant is not', async () => {
  const status = fixture({ routes: { complete: [new Error('offline')] } });
  assert.deepEqual(await status.upload(), approved.attachment);
  assert.deepEqual(status.waits, [1000]);
  const sign = fixture({ routes: { sign: [new Error('offline')] } });
  await assert.rejects(sign.upload(), { status: 0 });
  assert.equal(sign.calls.length, 1);
  assert.equal(sign.chunks.length, 0);
});

test('only upload-related requests opt into retries and never retry before a long cooldown', async () => {
  const f = fixture({ routes: { sign: [limited(240)], login: [limited(15)] } });
  await assert.rejects(f.upload(), /Uploads are busy/);
  await assert.rejects(f.api.apiFetch('/api/auth/login', { method: 'POST', auth: false, body: {} }), { status: 429, retryAfterMs: 15000 });
  assert.deepEqual(f.waits, []);
  assert.equal(f.chunks.length, 0);
});

// Exercise the provider's real delivery callback with the same local draft
// before and after a temporary limit on the final message.
function chat(f, client = 'client') {
  const source = ts.createSourceFile('provider.tsx', fs.readFileSync('components/providers/CommunityProvider.tsx', 'utf8'),
    ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let callback;
  function visit(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(source) === 'deliver') callback = node.initializer.arguments[0];
    ts.forEachChild(node, visit);
  }
  visit(source);
  const code = ts.transpile('(' + callback.getText(source) + ')', { target: ts.ScriptTarget.ES2022 });
  const upload = { draft: { file: video }, preview: 'blob:local' };
  const uploads = { current: new Map([[client, upload]]) };
  const states = [];
  let messages = [{ id: 'local:' + client, clientId: client, pending: true }];
  let conversations = [{ id: 'thread', updatedAt: '2026-01-01T00:00:00.000Z', lastMessage: null }];
  const deliver = vm.runInNewContext(code, {
    ...f.api, ...f.media, ...f.load('community'), ...f.load('community-messages'), ...f.load('user-error'),
    uploads, AbortController, URL, userIdRef: { current: 'owner' }, seenIdsRef: { current: new Set() },
    setMessagesFor(_id, update) { messages = update(messages); states.push(messages[0]); },
    setConversations(update) { conversations = update(conversations); },
    setError() {}, setWarning() {}, toast: { toast() {} },
  });
  return { send: () => deliver('thread', 'Caption', client, messages[0].attachment, 'reply', true),
    upload, uploads, states, latest: () => messages[0], preview: () => conversations[0].lastMessage };
}

test('the final message retries with the same attachment, client ID, caption and view-once flag', async () => {
  const saved = { id: 'saved', clientId: 'client', attachment: approved.attachment, conversationId: 'thread',
    text: 'Caption', from: 'owner', createdAt: '2026-01-01T00:01:00.000Z' };
  const f = fixture({ routes: { message: [limited(7), response(201, { message: saved })] } });
  const thread = chat(f);
  assert.equal(await thread.send(), true);
  assert.equal(thread.preview().text, 'Caption');
  const posts = f.calls.filter(x => x.action === 'message');
  assert.equal(posts.length, 2);
  assert.deepEqual(posts[0], posts[1]);
  assert.deepEqual(posts[1].body, { conversationId: 'thread', text: 'Caption', clientId: 'client',
    attachmentId: id, replyTo: 'reply', viewOnce: true });
  assert.deepEqual(f.waits, [7000]);
  assert.equal(f.chunks.length, 1);
  assert.ok(thread.states.some(state => state.uploadWaiting && state.uploadProgress === 100));
  assert.equal(thread.latest().id, 'saved');
  assert.equal(thread.uploads.current.size, 0);
});

test('immediate second media send recovers across a 20s outage with one check per file', async () => {
  const second = '2'.repeat(24);
  const saved = clientId => response(200, { message: {
    id: 'saved-' + clientId, clientId, from: 'owner', text: 'Caption', conversationId: 'thread',
    createdAt: '2026-01-01T00:01:00.000Z',
  } });
  const f = fixture({ routes: {
    sign: [response(200, grant), response(200, { ...grant, uploadId: second })],
    complete: [response(200, approved), response(200, { attachment: { ...approved.attachment, id: second } })],
    message: [saved('one'), response(500, {}), response(503, {}), new Error('offline'), response(504, {}), saved('two')],
  } });
  const first = chat(f, 'one');
  const next = chat(f, 'two');
  assert.equal(await first.send(), true);
  assert.equal(await next.send(), true);
  assert.equal(first.latest().id, 'saved-one');
  assert.equal(next.latest().id, 'saved-two');
  assert.deepEqual(f.calls.filter(x => x.action === 'complete').map(x => x.body.uploadId), [id, second]);
  assert.equal(f.chunks.length, 2);
  assert.deepEqual(f.waits, [1000, 3000, 6000, 12000]);
  const attempts = f.calls.filter(x => x.action === 'message' && x.body.clientId === 'two');
  assert.equal(attempts.length, 5);
  assert.ok(attempts.every(x => x.body.attachmentId === second && x.body.viewOnce));
  assert.ok(!next.states.some(item => item.failed));
});

test('an approved file still respects caption rejection, scanner failure and expired ownership', async () => {
  for (const [status, safety] of [[422, 'intimate_request'], [503, 'scan_unavailable'], [422, undefined]]) {
    const f = fixture({ routes: { message: [response(status, { safety })] } });
    assert.equal(await chat(f).send(), false);
    assert.deepEqual(f.waits, []);
    assert.equal(f.calls.filter(x => x.action === 'message').length, 1);
  }
});

test('canceling while a message waits to send prevents another post and discards its attachment', async () => {
  const f = fixture({ routes: { message: [limited(10)] }, onDelay: () => thread.upload.controller.abort() });
  const thread = chat(f);
  assert.equal(await thread.send(), false);
  await settle();
  assert.deepEqual(f.calls.map(x => x.action), ['sign', 'complete', 'message', 'discard']);
  assert.equal(f.calls.at(-1).body.uploadId, id);
});
