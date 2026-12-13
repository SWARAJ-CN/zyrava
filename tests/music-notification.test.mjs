import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function worker(maxActions = 2) {
  const handlers = {};
  const notices = [], messages = [];
  const source = { id: 'music-tab', type: 'window', postMessage: data => messages.push(data) };
  const self = {
    addEventListener(type, listener) { handlers[type] = listener; },
    clients: { get: async id => id === source.id ? source : null },
    registration: {
      async showNotification(title, options) {
        notices.push({ title, ...options, close() { this.closed = true; } });
      },
      async getNotifications({ tag }) { return notices.filter(item => item.tag === tag); },
    },
  };
  vm.runInNewContext(fs.readFileSync('public/sw.js', 'utf8'), {
    self, importScripts() { self.zyravaBuild = 'test'; }, Notification: { maxActions },
  });
  async function dispatch(type, input) {
    let promise;
    handlers[type]({ ...input, waitUntil: task => { promise = task; } });
    await promise;
  }
  const show = data => dispatch('message', {
    source, data: { type: 'zyrava:player-show', title: 'Track', artist: 'Artist', version: 'current', ...data },
  });
  return { dispatch, show, source, messages, notices };
}

test('the optional music notification is branded, quiet and scoped to the original player', async () => {
  const { show, dispatch, source, messages, notices } = worker();
  await show({ playing: true, liked: false });
  const notification = notices[0];
  assert.equal(notification.icon, '/icons/pwa-192x192.png');
  assert.equal(notification.silent, true);
  assert.deepEqual(Array.from(notification.actions, item => item.action), ['like', 'pause']);
  for (const action of ['pause', 'like']) {
    await dispatch('notificationclick', { notification, action });
    assert.equal(messages.at(-1).action, action);
    assert.equal(messages.at(-1).version, 'current');
  }
  await show({ playing: false, liked: true });
  assert.equal(notices[1].tag, notification.tag);
  assert.deepEqual(Array.from(notices[1].actions, item => item.action), ['unlike', 'play']);
  await dispatch('notificationclose', { notification });
  assert.equal(messages.at(-1).action, 'dismiss');
  await dispatch('message', { source, data: { type: 'zyrava:player-close' } });
  assert.equal(notices[1].closed, true);
});

test('guest shortcuts do not offer account writes and stale clients cannot control another tab', async () => {
  const { show, dispatch, messages, notices } = worker(1);
  await show({ playing: true, liked: null });
  assert.deepEqual(Array.from(notices[0].actions, item => item.action), ['pause']);
  await show({ playing: true, liked: false });
  assert.deepEqual(Array.from(notices[1].actions, item => item.action), ['like']);
  notices[1].data.clientId = 'closed-tab';
  await dispatch('notificationclick', { notification: notices[1], action: 'like' });
  assert.equal(notices[1].closed, true);
  assert.deepEqual(messages, []);
});
