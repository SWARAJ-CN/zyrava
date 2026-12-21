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
const spotify = load('spotify-playlist');
const { playlistShareData } = load('playlist-share', { './song-share': load('song-share'), './spotify-playlist': spotify });
const errors = load('user-error');
const source = { id: '473', title: 'Late nights', songCount: 32 };
const songs = Array.from({ length: 32 }, (_, index) => ({
  id: 'track' + index, title: 'Song ' + index, artist: 'Artist', streamUrl: 'https://example.invalid/private',
}));

test('catalogue shares point to the exact Zyrava playlist', () => {
  const data = playlistShareData('a/b?c', source.title);
  assert.equal(data.url, 'https://zyrava.vercel.app/playlist/a%2Fb%3Fc');
  assert.equal(data.title, source.title);
  assert.doesNotMatch(JSON.stringify(data), /private/);
});

test('personal shares contain one card and one opaque link without any track text or account key', async () => {
  const id = 'shared-' + 'a'.repeat(32);
  const api = library(async (path, { method, body }) => {
    assert.equal(path, '/api/library/playlist/share');
    assert.equal(method, 'POST');
    assert.deepEqual(body, { key: 'account-key' });
    return { id };
  });
  const image = new File(['art'], 'zyrava-playlist.png', { type: 'image/png' });
  const data = playlistShareData(await api.libraryShareId('account-key'), 'My favourites', image);
  assert.deepEqual(data, { title: 'My favourites', url: 'https://zyrava.vercel.app/playlist/' + id, files: [image] });
  const badApi = library(async () => ({ id: 'account-key' }));
  await assert.rejects(badApi.libraryShareId('account-key'), /playlist link/);
});

test('shared pages resolve personal and Spotify links without sending private keys to a catalogue', async () => {
  const token = 'a'.repeat(32);
  const id = 'shared-' + token;
  const album = '0CZe7Dr794Oi6fEFXo1u95';
  const { getSharedPlaylist } = load('shared-playlist-server', {
    './saavn': { getPlaylistDetail: async id => { assert.equal(id, source.id); return source; } },
    './spotify-playlist': spotify,
    './spotify-playlist-server': { getSpotifyCollection: async (kind, id) => {
      assert.equal(id, album);
      assert.equal(kind, 'album');
      return { id, title: 'Album', total: 1, tracks: [{ title: 'Song' }] };
    } },
  }, async url => {
    assert.equal(new URL(url).pathname, '/api/music/shared-playlists/' + token);
    return Response.json({ playlist: { id, songs } });
  });
  assert.equal((await getSharedPlaylist(id)).songs.length, songs.length);
  assert.equal(await getSharedPlaylist('saved-01234567-473'), null);
  assert.equal(await getSharedPlaylist('shared-invalid'), null);
  assert.equal(await getSharedPlaylist('spotify-invalid'), null);
  assert.equal((await getSharedPlaylist('spotify-album-' + album)).id, 'spotify-album-' + album);
  assert.equal(await getSharedPlaylist(source.id), source);
});

function library(apiFetch, fetch) {
  return load('library', { '@/lib/api': { apiFetch }, '@/lib/user-error': errors }, fetch);
}

test('like moves use song IDs even when search hides other rows, and leave the playing queue intact', async () => {
  const writes = [];
  const { moveLikedSong, saveLikeMove } = library(async (path, init) => writes.push({ path, ...init }));
  const [a, b, c, d] = songs;
  const original = Object.freeze([a, b, c, d]);
  const move = { songId: a.id, targetId: c.id, position: 'after' };
  const moved = moveLikedSong(original, move);
  assert.deepEqual(moved, [b, c, a, d]);
  assert.deepEqual(moveLikedSong(moved, { songId: a.id, targetId: b.id, position: 'before' }), original);
  assert.equal(moveLikedSong(moved, move), moved);
  assert.equal(moveLikedSong(original, { ...move, targetId: a.id }), original);
  assert.equal(moveLikedSong(original, { ...move, targetId: 'removed' }), original);
  await saveLikeMove(move);
  assert.deepEqual(writes, [{ path: '/api/library/likes/move', method: 'POST', body: move }]);
});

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
  const data = playlistShareData(await api.libraryShareId(playlist.id), playlist.name);
  assert.equal(data.url, 'https://zyrava.vercel.app/playlist/473');
  assert.equal(data.text, undefined);
  await api.deleteServerPlaylist(playlist.id);
  assert.deepEqual(writes[4], { url: '/api/library/playlist/delete', key: playlist.id });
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
  const data = playlistShareData(await api.libraryShareId(playlist.id), playlist.name);
  assert.equal(data.url, 'https://zyrava.vercel.app/playlist/spotify-' + list.id);
  assert.equal(data.text, undefined);
  assert.doesNotMatch(JSON.stringify(data), /Reprise|open.spotify|saved-/);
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
  const data = playlistShareData(await api.libraryShareId(playlist.id), playlist.name);
  assert.equal(data.url, 'https://zyrava.vercel.app/playlist/spotify-album-' + list.id);
  assert.equal(data.text, undefined);
});
