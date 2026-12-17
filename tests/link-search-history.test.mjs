import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as jsx from 'react/jsx-runtime';
import ts from 'typescript';

function load(fileName, imports, fetch) {
  const { outputText } = ts.transpileModule(readFileSync(fileName, 'utf8'), {
    fileName, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  new Function('exports', 'require', 'fetch', outputText)(exports, name => imports[name] ?? {}, fetch);
  return exports;
}

const spotify = load('lib/spotify-track-link.ts');
const youtube = 'https://www.youtube.com/watch?v=AbCdEfGhIjK';
const track = 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC';

// Use the real form handlers with a selected platform and a filled input.
function form({ url = youtube, source = 'youtube', byTitle = false, responses = [], failLog = false }) {
  const writes = [], matches = [], requests = [], links = [];
  const state = [{ id: source, label: source }, url, byTitle];
  const { LinkSearch } = load('components/features/music/LinkSearch.tsx', {
    'react/jsx-runtime': jsx,
    react: {
      useState: initial => [state.length ? state.shift() : initial, () => {}],
      useRef: current => ({ current }), useCallback: fn => fn, useEffect() {},
    },
    'framer-motion': { motion: { form: 'form' }, useReducedMotion: () => true },
    '@/lib/spotify-track-link': spotify,
    '@/lib/api': { apiFetch: async (path, options) => {
      writes.push({ path, ...options });
      if (failLog) throw new Error('History unavailable');
    } },
  }, async path => { requests.push(path); return responses.shift(); });
  const tree = LinkSearch({ onSearch: (query, link) => { matches.push(query); links.push(link); } });
  function find(node, type) {
    if (Array.isArray(node)) return node.map(child => find(child, type)).find(Boolean);
    if (node?.props) return node.type === type ? node.props : find(node.props.children, type);
  }
  const submit = () => find(tree, 'form').onSubmit({ preventDefault() {} });
  const cancel = () => find(tree, 'input').onChange({ target: { value: '' } });
  return { submit, cancel, writes, matches, requests, links };
}

test('explicit searches use the resolved link once per submission, even on a cache hit', async () => {
  const result = { sourceUrl: youtube, query: 'Song by Artist', song:{id:'the-recording', streamUrl:'https://audio.example/matched'} };
  const f = form({ url: youtube + '&si=tracking', responses: [Response.json(result), Response.json(result)], failLog: true });
  await Promise.all([f.submit(), f.submit()]);
  assert.equal(f.writes.length, 1);
  await f.submit();
  assert.deepEqual(f.matches, [result.query, result.query]);
  assert.deepEqual(f.links.map(link => link.song), [result.song, result.song]);
  assert.equal(f.writes.length, 2);
  assert.deepEqual(f.writes[0], {
    path: '/api/home-feed/link-searches', method: 'POST',
    body: { source: 'youtube', url: youtube, outcome: 'identified', query: result.query },
  });
});

test('YouTube never launches an automatic text search for an unverified or unavailable recording', async () => {
  for (const status of [200, 422]) {
    const f = form({ responses:[Response.json({sourceUrl:youtube,query:'Hello by Adele'}, {status})] });
    await f.submit();
    assert.deepEqual(f.matches, []);
    assert.equal(f.writes.length, 1);
    assert.equal(f.writes[0].body.outcome, status === 422 ? 'no_match' : 'unavailable');
  }
});

test('the Spotify device fallback replaces the failed result without duplicating the search', async () => {
  const f = form({ source: 'spotify', url: track + '?si=tracking', responses: [
    Response.json({ sourceUrl: track }, { status: 422 }),
    Response.json({ provider_name: 'Spotify', title: 'Reprise' }),
  ] });
  await f.submit();
  assert.equal(f.requests.length, 2);
  assert.deepEqual(f.writes.map(w => w.body), [{ source: 'spotify', url: track, outcome: 'identified', query: 'Reprise' }]);
});

test('no match and an unavailable provider are distinct outcomes for accepted links', async () => {
  const url = 'https://www.instagram.com/reel/Sample/';
  for (const [status, outcome] of [[422, 'no_match'], [503, 'unavailable']]) {
    const f = form({ source: 'instagram', url: url + '?igsh=tracking', responses: [Response.json({ sourceUrl: url }, { status })] });
    await f.submit();
    assert.deepEqual(f.writes.map(w => w.body), [{ source: 'instagram', url, outcome }]);
    assert.equal(f.matches.length, 0);
  }
});

test('typed titles, invalid pastes and aborted requests do not enter link history', async () => {
  const title = form({ byTitle: true, url: 'Plain title' });
  await title.submit();
  assert.deepEqual(title.matches, ['Plain title']);
  assert.equal(title.requests.length, 0);
  const invalid = form({ url: 'not a music link', responses: [Response.json({ error: 'invalid' }, { status: 400 })] });
  await invalid.submit();
  const canceled = form({ responses: [Response.json({ sourceUrl: youtube, query: 'Song' })] });
  const pending = canceled.submit();
  canceled.cancel();
  await pending;
  for (const f of [title, invalid, canceled]) assert.equal(f.writes.length, 0);
});

test('Spotify albums and playlists stay out of song search and its track-only history', async () => {
  for (const [kind, id] of [['album', '0CZe7Dr794Oi6fEFXo1u95'], ['playlist', '37i9dQZEVXbMDoHDwVN2tF']]) {
    const url = 'https://open.spotify.com/' + kind + '/' + id;
    for (const status of [200, 422]) {
      const f = form({ url, source: 'spotify', responses: [Response.json({
        kind, [kind]: status === 200 ? { id, title: 'Music', tracks: [] } : undefined, sourceUrl: url,
      }, { status })] });
      await f.submit();
      assert.deepEqual(f.requests, ['/api/music/link-search']);
      assert.deepEqual(f.matches, []);
      assert.deepEqual(f.writes, []);
    }
  }
});

test('Spotify profile searches never start a song lookup or send profile URLs to track history', async () => {
  const url = 'https://open.spotify.com/user/public-test-user';
  for (const status of [200, 422]) {
    const f = form({ url, source: 'spotify', responses: [Response.json({
      kind: 'profile', profile: status === 200 ? { playlists: [] } : undefined, sourceUrl: url,
    }, { status })] });
    await f.submit();
    assert.deepEqual(f.requests, ['/api/music/link-search']);
    assert.deepEqual(f.matches, []);
    assert.deepEqual(f.writes, []);
  }
});
