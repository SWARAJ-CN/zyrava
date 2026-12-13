import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

function load(name, globals = {}) {
  const code = ts.transpileModule(fs.readFileSync('lib/' + name + '.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, URL, ...globals });
  return exports;
}
const sharing = load('song-share');
const media = globals => load('media-session', { require: () => sharing, ...globals });

test('notification artwork uses available covers and falls back to the application icon', () => {
  const { mediaArtwork } = media();
  assert.equal(mediaArtwork({ image: '/cover.webp' })[0].src, '/cover.webp');
  assert.equal(mediaArtwork({ imageLarge: 'broken' })[0].src, '/icons/zyrava-mark.png');
  assert.equal(mediaArtwork({ image: '/a.jpg', imageLarge: '/a.jpg' }).length, 1);
});

test('the native card gets a square branded cover even when the catalogue disallows canvas access', async () => {
  const images = [], layers = [];
  const ctx = {
    drawImage: image => layers.push(image.src),
  };
  const canvas = { getContext: () => ctx, toDataURL: type => 'data:' + type };
  const { brandedCover, appIcon } = media({
    Image: class {
      naturalWidth = 640;
      naturalHeight = 480;
      async decode() {
        images.push(this.src);
        if (this.src.startsWith('https:')) throw Error('Cross-origin');
      }
    },
    document: { createElement: () => canvas },
  });
  const src = 'https://c.saavncdn.com/album.jpg';
  const cover = await brandedCover([{ src }]);
  assert.equal(cover.sizes, '512x512');
  assert.equal(canvas.width, 512);
  assert.equal(canvas.height, 512);
  assert.deepEqual(layers, ['/api/music/share-artwork?url=' + encodeURIComponent(src), appIcon]);
  layers.length = images.length = 0;
  await brandedCover([{ src: 'https://unrelated.invalid/image.jpg' }, { src: '/small.jpg' }]);
  assert.deepEqual(layers, ['/small.jpg', appIcon]);
  assert.ok(!images.some(url => url.startsWith('/api/')));
});

test('native progress is bounded and resets on track changes and unknown timelines', () => {
  const states = [];
  const { syncPosition } = media({ navigator: { mediaSession: { setPositionState: state => states.push(state) } } });
  syncPosition({ duration: 60, currentTime: 65, playbackRate: 1.25 });
  assert.equal(states[0].position, 60);
  assert.equal(states[0].playbackRate, 1.25);
  syncPosition(null);
  syncPosition({ duration: Infinity, currentTime: 2 });
  syncPosition({ duration: 60, currentTime: NaN });
  assert.deepEqual(states.slice(1), [undefined, undefined, undefined]);
});

test('worker updates retire only legacy player shortcuts and cannot create a second player', async () => {
  const handlers = {}, closed = [];
  const self = {
    addEventListener(type, listener) { handlers[type] = listener; },
    clients: { claim() {} },
    registration: {
      async getNotifications() {
        return ['zyrava:player', 'zyrava:open-community', 'zyrava:open-app'].map(action => ({
          data: { action }, close() { closed.push(action); },
        }));
      },
      showNotification() { assert.fail('Unexpected second notification'); },
    },
  };
  vm.runInNewContext(fs.readFileSync('public/sw.js', 'utf8'), {
    self, importScripts() {}, caches: { keys: async () => [] },
  });
  const pending = [];
  const waitUntil = task => pending.push(task);
  handlers.activate({ waitUntil });
  handlers.message?.({ source: { id: 'tab', type: 'window' }, data: { type: 'zyrava:player-show' }, waitUntil });
  await Promise.all(pending);
  assert.deepEqual(closed, ['zyrava:player']);
});
