import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import ts from 'typescript';

function load(name, imports = {}, fetch) {
  const { outputText } = ts.transpileModule(readFileSync('lib/' + name + '.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  new Function('exports', 'require', 'fetch', outputText)(exports, key => imports[key], fetch);
  return exports;
}
const { playlistShareData } = load('playlist-share', { './song-share': load('song-share') });
const errors = load('user-error');
const source = { id: '473', title: 'Late nights', songCount: 32 };
const songs = Array.from({ length: 32 }, (_, index) => ({
  id: 'track' + index, title: 'Song ' + index, artist: 'Artist', streamUrl: 'https://example.invalid/private',
}));

test('catalogue shares point to the exact Zyrava playlist', () => {
  const data = playlistShareData({ ...source, id: 'a/b?c', songs });
  assert.equal(data.url, 'https://zyrava.vercel.app/playlist/a%2Fb%3Fc');
  assert.equal(data.title, source.title);
  assert.doesNotMatch(JSON.stringify(data), /private/);
});

test('personal shares preserve order without account keys, audio URLs or local file IDs', () => {
  const data = playlistShareData({ id: 'account-key', name: 'My favourites', songs: [
    songs[3], songs[1], { ...songs[2], offline: { kind: 'local', id: 'file' } },
  ] });
  assert.match(data.text, /My favourites.*1\. Song 3.*\/song\/track3.*2\. Song 1.*\/song\/track1.*3\. Song 2/s);
  assert.doesNotMatch(JSON.stringify(data), /account-key|private|track2/);
});

function library(apiFetch, fetch) {
  return load('library', { '@/lib/api': { apiFetch }, '@/lib/user-error': errors }, fetch);
}

test('saving a catalogue playlist preserves order and identity across the account API batches', async () => {
  const writes = [];
  const api = library(async (url, { body }) => writes.push({ url, ...body }), async url => {
    assert.equal(url, '/api/music/playlists/473');
    return Response.json({ playlist: { ...source, songs: [...songs, songs[0]] } });
  });
  const { playlist } = await api.saveCatalogueCopy(source, ['Late Nights', 'Late nights (2)'], new AbortController().signal);
  assert.equal(api.catalogueSource(playlist.id), source.id);
  assert.equal(api.catalogueSource('my-custom-list'), undefined);
  assert.equal(writes[0].url, '/api/library/playlist');
  assert.equal(writes[0].name, 'Late nights (3)');
  assert.ok(writes.every(write => write.key === playlist.id));
  assert.deepEqual(writes.slice(1).map(batch => batch.songs.length), [15, 15, 2]);
  assert.deepEqual(writes.slice(1).flatMap(batch => batch.songs), songs);
  assert.deepEqual(playlist.songs, songs);
});

test('a failed batch rolls back only the newly created copy and the next attempt gets a fresh key', async () => {
  const writes = [];
  const api = library(async (url, { body }) => {
    writes.push([url, body.key]);
    if (writes.length === 3) throw new Error('batch failed');
  });
  const signal = new AbortController().signal;
  await assert.rejects(api.saveCatalogueCopy({ ...source, songs }, [], signal), /batch failed/);
  assert.deepEqual(writes[3], ['/api/library/playlist/delete', writes[0][1]]);
  const { playlist } = await api.saveCatalogueCopy({ ...source, songs }, [], signal);
  assert.notEqual(playlist.id, writes[0][1]);
  assert.equal(api.catalogueSource(playlist.id), source.id);
});

test('missing, mismatched and oversized playlists never create an empty or partial library entry', async () => {
  let writes = 0;
  const api = library(async () => { writes++; }, async () => Response.json({ playlist: { ...source, id: 'another', songs } }));
  const signal = new AbortController().signal;
  await assert.rejects(api.saveCatalogueCopy(source, [], signal), /load/);
  await assert.rejects(api.saveCatalogueCopy({ ...source, songs: [] }, [], signal), /no available tracks/);
  const large = Array.from({ length: 501 }, (_, id) => ({ id: String(id) }));
  await assert.rejects(api.saveCatalogueCopy({ ...source, songs: large }, [], signal), /500 tracks/);
  assert.equal(writes, 0);
});

test('Spotify copies preserve duplicates and incomplete counts without sharing external redirects', async () => {
  const { spotifySnapshot, spotifySource } = load('spotify-playlist');
  const writes = [];
  const api = library(async (url, { body }) => writes.push(body));
  const track = { uri: 'spotify:track:4uLU6hMCjMI75M1A2tKUQC', title: 'Reprise', duration: 200, artist: 'Artist' };
  const list = { id: '37i9dQZEVXbMDoHDwVN2tF', title: 'Mix', image: 'https://i.scdn.co/image/123',
    total: 50, tracks: [track, { uri: '', title: 'Unavailable track', artist: '', duration: 0 }, track] };
  const detail = spotifySnapshot(list);
  const { playlist } = await api.saveCatalogueCopy(detail, [], new AbortController().signal);
  assert.deepEqual(writes[1].songs.map(s => s.title), ['Reprise', 'Unavailable track', 'Reprise']);
  assert.equal(new Set(writes[1].songs.map(s => s.id)).size, 3);
  assert.equal(writes[1].songs[0].image, list.image);
  assert.deepEqual(spotifySource(api.catalogueSource(playlist.id)), {
    id: list.id, kind: "playlist", partial: { saved: 3, total: 50 },
  });
  assert.ok(playlist.songs.every(s => !s.pageUrl));
  playlist.songs[0].pageUrl = 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC';
  const { text } = playlistShareData(playlist);
  assert.match(text, /1\. Reprise.*2\. Unavailable track.*3\. Reprise/s);
  assert.doesNotMatch(text, /https?:|saved-/);
  assert.notEqual(spotifySnapshot({ ...list, total: 3 }).id, detail.id);
});

test('saved Spotify albums retain their original credits and a distinct source after account sync', async () => {
  const { spotifySnapshot, spotifySource } = load('spotify-playlist');
  const api = library(async () => {});
  const list = { kind: 'album', id: '0CZe7Dr794Oi6fEFXo1u95', year: '2007', total: 1,
    title: 'Abraham And Lincoln (Original Motion Picture Soundtrack)', image: 'https://i.scdn.co/image/cover',
    tracks: [{ uri: 'spotify:track:349vbUFi1zP43jZZrktkHe', title: 'Uduraajamukhi', artist: 'Ouseppachan, Manjari', duration: 273 }] };
  const detail = spotifySnapshot(list);
  const { playlist } = await api.saveCatalogueCopy(detail, [], new AbortController().signal);
  assert.notEqual(detail.id, spotifySnapshot({ ...list, kind: 'playlist' }).id);
  assert.deepEqual(spotifySource(api.catalogueSource(playlist.id)), { kind: 'album', id: list.id, partial: null });
  assert.equal(playlist.name, 'Abraham And Lincoln');
  assert.equal(playlist.songs[0].album, list.title);
  assert.equal(playlist.songs[0].year, '2007');
  assert.equal(playlist.songs[0].artist, list.tracks[0].artist);
  assert.doesNotMatch(JSON.stringify(playlistShareData(playlist)), /https?:|saved-/);
});
