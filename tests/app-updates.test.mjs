import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const source = ts.transpileModule(fs.readFileSync('lib/app-updates.ts', 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
}).outputText;

function browser({ worker = true, production = true } = {}) {
  const state = { build: 'first', requests: [], updates: 0, reloads: 0, media: [], busy: false };
  const timers = new Map();
  const window = Object.assign(new EventTarget(), {
    setInterval: (fn, delay) => timers.set(delay, fn) && delay,
    setTimeout: (fn, delay) => timers.set(delay, fn) && delay,
    clearTimeout: id => timers.delete(id),
    clearInterval: id => timers.delete(id),
    location: { reload: () => state.reloads++ },
  });
  const document = Object.assign(new EventTarget(), {
    querySelector: () => state.dialog,
    querySelectorAll: () => state.media,
  });
  const navigator = { onLine: true };
  if (worker) navigator.serviceWorker = Object.assign(new EventTarget(), {
    getRegistration: async () => ({ update: () => state.updates++ }),
  });
  const exports = {};
  vm.runInNewContext(source, {
    exports, window, document, navigator, AbortController,
    process: { env: { NODE_ENV: production ? 'production' : 'development', NEXT_PUBLIC_APP_BUILD: 'first' } },
    sessionStorage: {
      getItem: () => state.lastReload,
      setItem: (_, value) => { state.lastReload = value; },
    },
    fetch: async (url, init) => {
      state.requests.push({ url, ...init });
      if (state.failure) throw new Error('network');
      return { ok: true, headers: new Headers({ 'X-Zyrava-Build': state.build }) };
    },
  });
  const start = () => exports.startAppUpdates(() => state.busy);
  return { state, window, document, navigator, timers, start };
}

const settle = () => new Promise(resolve => setImmediate(resolve));

test('production web checks for a new build without a service worker and avoids reload loops', async () => {
  const { state, timers, start, window } = browser({ worker: false });
  const stop = start();
  await settle();
  assert.equal(state.reloads, 0);
  assert.equal(state.requests[0].url, '/app-version.js');
  assert.equal(state.requests[0].cache, 'no-store');
  assert.equal(state.requests[0].method, 'HEAD');
  state.build = 'second';
  await timers.get(60_000)();
  window.dispatchEvent(new Event('focus'));
  assert.equal(state.reloads, 1);
  stop();
  assert.equal(timers.size, 0);
  const stopAgain = start();
  await settle();
  assert.equal(state.reloads, 1);
  state.build = 'third';
  await timers.get(60_000)();
  assert.equal(state.reloads, 2);
  stopAgain();
});

test('an installed app updates in the background and waits for playback and unsaved work', async () => {
  const { state, start, timers, navigator, document } = browser();
  const stop = start();
  await settle();
  navigator.serviceWorker.dispatchEvent(new Event('controllerchange'));
  await settle();
  assert.equal(state.reloads, 0);
  state.media = [{ paused: false, ended: false }];
  state.build = 'second';
  document.dispatchEvent(new Event('visibilitychange'));
  await settle();
  assert.equal(state.updates, 1);
  assert.equal(state.reloads, 0);
  state.media[0].paused = true;
  state.busy = true;
  timers.get(5_000)();
  assert.equal(state.reloads, 0);
  state.busy = false;
  timers.get(5_000)();
  await settle();
  assert.equal(state.updates, 1);
  assert.equal(state.reloads, 1);
  stop();
});

test('offline sessions retry on reconnect, ignore network failures and stop on unmount', async () => {
  const { state, navigator, window, start } = browser();
  navigator.onLine = false;
  const stop = start();
  assert.equal(state.requests.length, 0);
  state.build = 'second';
  state.failure = true;
  navigator.onLine = true;
  window.dispatchEvent(new Event('online'));
  await settle();
  assert.equal(state.reloads, 0);
  state.failure = false;
  window.dispatchEvent(new Event('pageshow'));
  stop();
  await settle();
  window.dispatchEvent(new Event('focus'));
  assert.equal(state.reloads, 0);
  assert.equal(state.requests.length, 2);
});

test('development leaves updates to Next.js', () => {
  const { state, start, timers } = browser({ production: false });
  start();
  assert.equal(timers.size, 0);
  assert.equal(state.requests.length, 0);
});
