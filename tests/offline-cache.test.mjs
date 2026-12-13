import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

test('sticker artwork is cached on demand, leaving audio, failed loads and private media uncached', async () => {
  const origin = 'https://app.test';
  const handlers = {}, saved = new Map();
  let requests = 0;
  const self = { location: { origin }, addEventListener(type, handle) { handlers[type] = handle; } };
  vm.runInNewContext(fs.readFileSync('public/sw.js', 'utf8'), {
    self, URL, importScripts() { self.zyravaBuild = 'test'; },
    fetch: async () => new Response('image', { status: ++requests === 1 ? 503 : 200 }),
    caches: { open: async () => ({
      match: async request => saved.get(request.url),
      put: async (request, response) => saved.set(request.url, response),
    }) },
  });
  function load(path, destination = 'image') {
    let response;
    handlers.fetch({
      request: { url: origin + path, method: 'GET', destination },
      respondWith(promise) { response = promise; },
    });
    return response;
  }
  const image = '/stickers/mssgs/funny-drama-cat-popcorn.webp';
  assert.equal(load('/api/media/private'), undefined);
  assert.equal(load('/stickers/ttstickers/voice.ogg', 'audio'), undefined);
  assert.equal(load(image + '?preview'), undefined);
  assert.equal(requests, 0);
  assert.equal((await load(image)).status, 503);
  assert.equal(saved.size, 0);
  assert.equal((await load(image)).status, 200);
  assert.equal((await load(image)).status, 200);
  assert.equal(requests, 2);
});

test('only the anonymous offline document can replace the offline shell', async () => {
  const handlers = {};
  const writes = [];
  const origin = 'https://app.test';
  const self = {
    location: { origin },
    addEventListener(type, handler) { handlers[type] = handler; },
  };
  let shell;
  const requests = [];
  const navigation = { status: 200, url: origin + '/' };
  vm.runInNewContext(fs.readFileSync('public/sw.js', 'utf8'), {
    self, URL, importScripts() { self.zyravaBuild = 'test'; },
    fetch: async (url, options) => {
      if (typeof url !== 'string') return navigation;
      requests.push({ url, options });
      return shell;
    },
    caches: { open: async () => ({
      match: async () => undefined, addAll: async () => {},
      put: (key, response) => writes.push({ key, response }),
    }) },
  });
  async function navigate(path, options = {}) {
    const pending = [];
    shell = {
      url: origin + '/offline-shell', status: 200,
      clone: () => new Response('<html></html>'),
      headers: new Headers({ 'Content-Type': 'text/html; charset=utf-8' }),
      ...options,
    };
    let request;
    handlers.fetch({
      request: { method: 'GET', mode: 'navigate', url: origin + path },
      respondWith(result) { request = result; },
      waitUntil(promise) { pending.push(promise); },
    });
    if (path.startsWith('/api/')) assert.equal(request, undefined);
    else assert.equal(await request, navigation);
    await Promise.all(pending);
  }
  await navigate('/api/auth/csrf');
  await navigate('/login');
  assert.equal(requests.length, 0);
  await navigate('/', { status: 500 });
  await navigate('/', { redirected: true });
  await navigate('/', { url: origin + '/login' });
  await navigate('/', { headers: new Headers({ 'Content-Type': 'application/json' }) });
  for (const value of ['private', 'no-store']) {
    await navigate('/', { headers: new Headers({ 'Content-Type': 'text/html', 'Cache-Control': value }) });
  }
  assert.deepEqual(writes, []);
  await navigate('/?next=/settings');
  assert.deepEqual(writes, [{ key: '/offline-shell', response: shell }]);
  for (const { url, options } of requests) {
    assert.equal(url, '/offline-shell');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.redirect, 'error');
  }
});

test('a new worker prepares its own offline assets before activation and preserves unrelated caches', async () => {
  const handlers = {};
  const events = [];
  const origin = 'https://app.test';
  const self = {
    location: { origin },
    registration: { active: {} },
    addEventListener(type, handler) { handlers[type] = handler; },
    skipWaiting() { events.push('skip'); },
    clients: { claim() { events.push('claim'); } },
  };
  const names = new Set(['zyrava-shell-v5', 'zyrava-assets-v6', 'zyrava-downloads']);
  let fail = true;
  vm.runInNewContext(fs.readFileSync('public/sw.js', 'utf8'), {
    self, URL,
    importScripts(path) {
      assert.equal(path, '/app-version.js');
      self.zyravaBuild = 'release';
    },
    fetch: async () => ({
      status: 200, url: origin + '/offline-shell', headers: new Headers({ 'Content-Type': 'text/html' }),
      clone: () => new Response('<script src="/_next/static/new.js"></script><a href="/api/auth">Sign in</a>'),
    }),
    caches: {
      keys: async () => [...names],
      delete: async name => names.delete(name),
      open: async name => {
        names.add(name);
        return {
          match: async () => undefined,
          addAll: async paths => {
            assert.deepEqual([...paths], [origin + '/_next/static/new.js']);
            if (fail) throw new Error('chunk unavailable');
            events.push('assets');
          },
          put: async () => events.push('shell'),
        };
      },
    },
  });
  const dispatch = type => new Promise((resolve) => handlers[type]({ waitUntil: resolve }));
  await assert.rejects(dispatch('install'), /chunk unavailable/);
  assert.deepEqual(events, []);
  assert.deepEqual([...names], ['zyrava-shell-v5', 'zyrava-assets-v6', 'zyrava-downloads']);
  fail = false;
  await dispatch('install');
  await dispatch('activate');
  assert.deepEqual(events, ['assets', 'shell', 'skip', 'claim']);
  assert.deepEqual([...names], ['zyrava-downloads', 'zyrava-shell-release', 'zyrava-assets-release']);
});
