import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import ts from 'typescript';
const require = createRequire(import.meta.url);
function loader({ fetch, bases = '', mocks = {}, env = {} } = {}) {
  const cache = new Map();
  function load(filename) {
    filename = path.resolve(filename);
    if (cache.has(filename)) return cache.get(filename).exports;
    const loaded = { exports: {} }; cache.set(filename, loaded);
    const source = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
    }).outputText;
    const localRequire = (name) => {
      if (name in mocks) return mocks[name];
      if (name === "undici" && fetch) return { Agent: require(name).Agent, fetch };
      if (name.startsWith('@/')) return load(`${name.slice(2)}.ts`);
      if (name.startsWith('.')) return load(path.resolve(path.dirname(filename), `${name}.ts`));
      return require(name);
    };
    new Function('module', 'exports', 'require', 'fetch', 'process', source)(loaded, loaded.exports, localRequire, fetch, { env: { MUSIC_API: bases, ...env } });
    return loaded.exports;
  }
  return load;
}
const ranker = loader()('lib/search-relevance.ts');
const song = (id, title = 'The Child In Us', artist = 'Enigma', album = 'Le Roi Est Mort, Vive Le Roi!') => ({
  id, title, artist, album, duration: 290, year: '1996', language: 'english', image: '', imageLarge: '', streamUrl: 'https://audio.example/song.mp3', pageUrl: '',
});
const original = song('original');
const instrumental = song('instrumental', 'The Child In Us (Enigma)', 'Instrumental Love Songs');
const remix = song('remix', 'The Child In Us (Remix)');

test('exact original outranks covers and tolerates an artist transposition', () => {
  for (const query of ['The Child in Us', 'The Child in Us by Enigma', 'The Child in Us by engima', 'The Child in Us Enigma', 'Enigma The Child in Us']) {
    assert.equal(ranker.rankSearchResults([instrumental, remix, original], query)[0].id, 'original');
    assert.equal(ranker.searchRelevance(original, query).confident, true);
  }
  assert.equal(ranker.searchRelevance(song('hidden', 'The Child In Us', 'Instrumental Love Songs'), 'The Child in Us').confident, false);
});
test('explicit remixes and instrumentals remain searchable', () => {
  assert.equal(ranker.rankSearchResults([original, remix], 'The Child in Us remix')[0].id, 'remix');
  const karaoke = song('karaoke', 'The Child In Us (Karaoke)');
  assert.equal(ranker.rankSearchResults([original, karaoke], 'The Child In Us karaoke')[0].id, 'karaoke');
  assert.equal(ranker.normalizeSearch('  BÉYONCÉ — Halo! '), 'beyonce halo');
  assert.equal(ranker.searchIntent('Stand by Me').artist, '');
});

test('La Bouche originals outrank unrelated artists and unrequested club, house and 2023 mixes', () => {
  const exact = song('la-bouche', 'Be My Lover', 'La Bouche', 'Sweet Dreams');
  const others = [
    song('m4tt3rs', 'Be My Lover', 'M4TT3RS, Faber Arena, NFTwentyOne', 'Be My Lover'),
    song('sans-effort', 'Be My Lover', 'Sans Effort', 'Be My Lover'),
    song('house', 'Be My Lover (House Mix)', 'La Bouche', 'Sweet Dreams'),
    song('club', 'Be My Lover (Club Mix)', 'La Bouche', 'All Mixed Up'),
    song('2023', 'Be My Lover (2023 Mix)', 'Hypaton, David Guetta', 'Be My Lover (2023 Mix)'),
  ];
  for (const query of ['La bouche Be My Lover', 'Be My Lover La Bouche', 'Be My Lover by La Bouche']) {
    assert.equal(ranker.rankSearchResults([...others, exact], query)[0].id, exact.id);
    assert.ok(ranker.searchRelevance(exact, query).confident);
    assert.ok(others.every(s => !ranker.searchRelevance(s, query).confident));
  }
  // The album can identify a mix even if the upstream title omits the suffix.
  assert.equal(ranker.searchRelevance(song('hidden-mix', 'Be My Lover', 'La Bouche', 'Be My Lover (House Mix)'), 'Be My Lover').confident, false);
  assert.equal(ranker.rankSearchResults([exact, ...others], 'Be My Lover House Mix')[0].id, 'house');
  assert.equal(ranker.rankSearchResults([exact, ...others], 'Be My Lover 2023 Mix')[0].id, '2023');
});
function raw(s) { return { id: s.id, name: s.title, artists: { primary: [{ name: s.artist }] }, album: { name: s.album }, duration: s.duration, downloadUrl: [{ quality: '320kbps', url: s.streamUrl }] }; }
const payload = (songs, total = songs.length) => Response.json({ success: true, data: { results: songs.map(raw), total } });

function directPayload(songs) {
  const forge = require('node-forge');
  return Response.json({ total: songs.length, results: songs.map(s => {
    const cipher = forge.cipher.createCipher('DES-ECB', forge.util.createBuffer('38346591'));
    cipher.start({ iv: forge.util.createBuffer('00000000') });
    cipher.update(forge.util.createBuffer(s.streamUrl));
    cipher.finish();
    return { id: s.id, title: s.title, more_info: {
      album: s.album, duration: s.duration,
      encrypted_media_url: forge.util.encode64(cipher.output.getBytes()),
      artistMap: { primary_artists: [{ name: s.artist }] },
    } };
  }) });
}

test('typed searches consult the direct catalogue before a mirror with a same-title cover', async () => {
  const calls = [];
  const exact = song('la-bouche', 'Be My Lover', 'La Bouche', 'Sweet Dreams');
  const api = loader({ bases: 'https://limited.example/api', fetch: async url => {
    calls.push(url.hostname);
    return url.hostname === 'www.jiosaavn.com' ? directPayload([exact])
      : payload([song('cover', 'Be My Lover', 'Sans Effort', 'Be My Lover')]);
  } })('lib/saavn.ts');
  assert.equal((await api.searchSongs('Be My Lover', 10)).songs[0].artist, 'La Bouche');
  assert.deepEqual(calls, ['www.jiosaavn.com']);
  assert.equal((await api.searchSongs('La Bouche Be My Lover', 10)).songs[0].id, exact.id);
});

test('an empty regional catalogue still consults configured mirrors for the original', async () => {
  const exact = song('la-bouche', 'Be My Lover', 'La Bouche', 'Sweet Dreams');
  const api = loader({ bases: 'https://mirror.example/api', fetch: async url =>
    url.hostname === 'www.jiosaavn.com' ? directPayload([]) : payload([exact]),
  })('lib/saavn.ts');
  assert.equal((await api.searchSongs('La Bouche Be My Lover', 10)).songs[0].id, exact.id);
});

test('a successful but weak mirror response triggers a quality fallback, then keeps that source for pagination', async () => {
  const calls = [];
  const load = loader({ bases: 'https://weak.example/api,https://good.example/api', fetch: async (url) => {
    calls.push(new URL(url));
    if (url.hostname === 'weak.example') return payload([instrumental]);
    if (url.hostname === 'good.example') {
      const page = Number(url.searchParams.get('page'));
      if (page === 1) return payload([original, ...Array.from({length: 29}, (_, i) => song(`s${i}`, `Other ${i}`))], 60);
      return payload(Array.from({length: 30}, (_, i) => song(`tail${i}`, `Tail ${i}`)), 60);
    }
    throw new Error('direct source temporarily unavailable');
  }});
  const api = load('lib/saavn.ts');
  const first = await api.searchSongs('The Child in Us by engima', 10, 1);
  assert.equal(first.songs[0].id, 'original');
  const count = calls.length;
  const suggestions = await api.searchSongs('The Child in Us by engima', 6, 1);
  assert.deepEqual(suggestions.songs, first.songs.slice(0, 6));
  assert.equal(calls.length, count, 'suggestions reuse the same quality decision');
  await api.searchSongs('The Child in Us by engima', 10, 4);
  assert.equal(calls.at(-1).hostname, 'good.example');
  assert.equal(calls.at(-1).searchParams.get('page'), '2');
});
test('title-only retrieval recovers an original excluded by the artist typo upstream', async () => {
  const load = loader({ bases: 'https://mirror.example/api', fetch: async (url) => {
    if (url.hostname !== 'mirror.example') throw new Error('unavailable');
    return payload(url.searchParams.get('query') === 'The Child in Us' ? [original] : [instrumental]);
  }});
  assert.equal((await load('lib/saavn.ts').searchSongs('The Child in Us by engima')).songs[0].id, 'original');
});
test('window pagination does not discard overfetched tracks and preserves recording variants', async () => {
  const load = loader({ bases: 'https://mirror.example', fetch: async (url) => {
    const page = Number(url.searchParams.get('page'));
    return payload(Array.from({length: 30}, (_, i) => song(String((page - 1) * 30 + i), `Track ${(page - 1) * 30 + i}`)), 60);
  }});
  const api = load('lib/saavn.ts');
  const pages = await Promise.all([1,2,3,4].map((page) => api.searchSongs('browse', 10, page, { quality: false })));
  assert.deepEqual(pages.flatMap(p => p.songs.map(s => s.id)), Array.from({length: 40}, (_, i) => String(i)));
  assert.equal(api.dedupeSongs([original, remix]).length, 2);
});
test('feed fills a three-song first batch, preserves overflow on jumps and keeps Previous stable', async () => {
  const getPage = loader()('lib/feed-pagination.ts').createFeedPager(10);
  const { signal } = new AbortController();
  const tracks = Array.from({ length: 22 }, (_, i) => song(String(i), `Track ${i}`));
  const batches = [tracks.slice(0, 3), [{ ...tracks[0], id: 'another-album' }, ...tracks.slice(3, 12)], tracks.slice(12)];
  const calls = [];
  const read = async i => {
    calls.push(i);
    return { songs: batches[i], remainingPages: batches.length - i - 1 };
  };
  const first = await getPage(0, read, signal);
  assert.deepEqual(calls, [0, 1]);
  assert.equal(first.total, undefined);
  const last = await getPage(2, read, signal);
  const middle = await getPage(1, read, signal);
  const previous = await getPage(0, read, signal);
  assert.deepEqual(previous.songs, first.songs);
  assert.deepEqual([first, middle, last].map(p => [p.offset, p.songs.length]), [[0, 10], [10, 10], [20, 2]]);
  assert.deepEqual([first, middle, last].flatMap(p => p.songs), tracks);
  assert.equal(last.total, 22);
  assert.equal(last.pageCount, 3);
  assert.deepEqual(calls, [0, 1, 2]);
});

test('sparse feed counts actual rows, limits lookahead and suppresses an empty last page', async () => {
  const getPage = loader()('lib/feed-pagination.ts').createFeedPager(10);
  const { signal } = new AbortController();
  const tracks = Array.from({ length: 13 }, (_, i) => song(String(i), `Recording ${i}`));
  let calls = 0;
  const read = async i => {
    calls++;
    if (i === 0) return { songs: tracks.slice(0, 3), remainingPages: 245 };
    if (i === 4) return { songs: tracks.slice(3), remainingPages: 1 };
    return { songs: [], remainingPages: i < 4 ? 245 - i : 0 };
  };
  const first = await getPage(0, read, signal);
  assert.equal(calls, 4);
  assert.equal(first.songs.length, 3);
  const next = await getPage(1, read, signal);
  assert.equal(next.offset, 3);
  assert.equal(next.songs.length, 10);
  const end = await getPage(2, read, signal);
  assert.equal(end.batch, 1);
  assert.equal(end.pageCount, 2);
  assert.equal(end.total, 13);
});

test('a failed top-up leaves matching songs visible and retries the same source on Next', async () => {
  const getPage = loader()('lib/feed-pagination.ts').createFeedPager(2);
  const { signal } = new AbortController();
  const first = await getPage(0, async i => {
    if (i) throw new Error('Offline');
    return { songs: [original], remainingPages: 1 };
  }, signal);
  assert.deepEqual(first.songs, [original]);
  const next = await getPage(1, async i => {
    assert.equal(i, 1);
    return { songs: [remix], remainingPages: 0 };
  }, signal);
  assert.equal(next.offset, 1);
  assert.deepEqual(next.songs, [remix]);
});

test('cancelled lookahead never consumes the next tracks or commits a stale page', async () => {
  const getPage = loader()('lib/feed-pagination.ts').createFeedPager(2);
  const controller = new AbortController();
  await assert.rejects(getPage(0, async i => {
    if (!i) return { songs: [original], remainingPages: 1 };
    controller.abort();
    return { songs: [instrumental], remainingPages: 0 };
  }, controller.signal), { name: 'AbortError' });
  const retry = await getPage(0, async i => {
    assert.equal(i, 1);
    return { songs: [remix], remainingPages: 0 };
  }, new AbortController().signal);
  assert.deepEqual(retry.songs, [original, remix]);
});

test('typed searches do not demote the requested artist for diversity', () => {
  const load = loader();
  const songs = [instrumental, original, song('second'), song('third')];
  assert.deepEqual(load('lib/recommend.ts').rankSongs(songs, { query: 'The Child in Us by Enigma' }).slice(0,3).map(s => s.id), ['original','second','third']);
});

test('Malayalam devotional queries stay scoped and exclude other languages before ranking', () => {
  const load = loader();
  const { VIBES, vibeQueries } = load('components/features/music/filters.ts');
  const { rankSongs } = load('lib/recommend.ts');
  const devotional = VIBES.find(vibe => vibe.value === 'devotional');
  const context = { regionLabels: ['Malayalam'], vibes: [devotional] };
  for (const page of [0, 1, 8]) {
    const queries = vibeQueries(devotional, context.regionLabels, page);
    assert.ok(queries.includes('malayalam devotional songs'));
    assert.ok(queries.every(query => query.startsWith('malayalam ')));
  }
  const hymn = song('hymn', 'Pampa Ganapathy', 'Singer', 'Devotional Songs');
  const pool = [
    ...['Hindi', 'Tamil', '', 'Malayalam Hindi'].map(language => ({ ...hymn, language })),
    { ...song('artist', 'Love Song', 'Krishna', 'Drama'), language: 'Malayalam' },
    { ...hymn, id: 'correct', language: '  MALAYALAM ' },
    { ...song('local', 'അയ്യപ്പ ശരണം'), language: 'മലയാളം' },
  ];
  assert.deepEqual(rankSongs(pool, context).map(s => s.id), ['correct', 'local']);
  assert.deepEqual(rankSongs(pool.slice(0, 5), context), []);
  assert.deepEqual(rankSongs(pool, { ...context, query: 'Pampa Ganapathy' }).map(s => s.id), ['correct', 'local']);
});

test('language selection uses whole tags, with alternatives within a group and unrestricted Mix', () => {
  const load = loader();
  const { rankSongs } = load('lib/recommend.ts');
  const pool = ['Malayalam', 'Malay', 'Korean', 'Oriya', 'Hindi'].map(language => ({ ...song(language), language }));
  const ids = (...regionLabels) => rankSongs(pool, { regionLabels }).map(s => s.id);
  assert.deepEqual(ids('Malay'), ['Malay']);
  assert.deepEqual(ids('Malayalam', 'Hindi'), ['Malayalam', 'Hindi']);
  assert.deepEqual(ids('K-pop', 'Odia'), ['Korean', 'Oriya']);
  assert.equal(ids('Mix').length, pool.length);
});

test('home defaults to Mix and shuffles across language pools without changing cached results', () => {
  const { REGIONS } = loader()('components/features/music/regions.ts');
  const { mixFeedPools } = loader()('lib/feed-mix.ts');
  assert.equal(REGIONS[0].label, 'Mix');
  assert.deepEqual(REGIONS[0].queries, REGIONS.slice(1).flatMap(region => region.queries));
  assert.ok(REGIONS[0].queries.includes('japanese songs'));
  assert.ok(REGIONS[0].queries.includes('spanish songs'));
  const pools = [['en1', 'en2', 'en3'], ['hi1', 'hi2'], [], ['ta1', 'ta2']];
  const before = structuredClone(pools);
  const mixed = mixFeedPools(pools, () => 0);
  assert.deepEqual(pools, before);
  assert.deepEqual([...mixed].sort(), pools.flat().sort());
  assert.equal(new Set(mixed.slice(0, 3).map((id) => id.slice(0, 2))).size, 3);
  assert.notDeepEqual(mixed, mixFeedPools(pools, () => 0.99));
  assert.deepEqual(mixFeedPools([]), []);
});


test('catalogue additions are searchable regions and join the mix once', () => {
  const { REGIONS, addCatalogueLanguages } = loader()('components/features/music/regions.ts');
  const expanded = addCatalogueLanguages(REGIONS, [' Icelandic ', 'ICELANDIC', 'hindi', 'korean', 'unknown', null]);
  assert.equal(expanded.length, REGIONS.length + 1);
  assert.equal(expanded.at(-1).label, 'Icelandic');
  assert.deepEqual(expanded[0].queries, expanded.slice(1).flatMap(region => region.queries));
  assert.equal(addCatalogueLanguages(expanded, ['icelandic']), expanded);
});

test('shared song lookup retrieves the exact id, ignoring a mirror’s unrelated recording', async () => {
  const calls = [];
  const api = loader({ bases: 'https://wrong.example/api,https://good.example/api', fetch: async (url) => {
    const requested = new URL(url);
    calls.push(requested);
    if (requested.hostname === 'www.jiosaavn.com') return Response.json({ songs: [] });
    const songs = requested.hostname === 'wrong.example' ? [raw(remix)] : [raw(original)];
    return Response.json({ success: true, data: songs });
  } })('lib/saavn.ts');
  assert.equal((await api.getSongDetail('original')).id, 'original');
  assert.ok(calls.some(url => url.pathname === '/api/songs/original'));
  assert.ok(calls.some(url => url.searchParams.get('pids') === 'original'));
  assert.ok(calls.every(url => !url.pathname.includes('search')));
});

test('invalid or missing shared song ids never fall back to another track', async () => {
  let calls = 0;
  const api = loader({ fetch: async () => { calls++; return Response.json({ songs: [] }); } })('lib/saavn.ts');
  assert.equal(await api.getSongDetail('../private'), null);
  assert.equal(calls, 0);
  assert.equal(await api.getSongDetail('missing'), null);
  assert.equal(calls, 1);
});

test('Mix keeps chart leaders first, rotates languages, and removes duplicate recordings', () => {
  const { interleaveCharts } = loader()('lib/trending-mix.ts');
  const english = [song('en1', 'English one', 'A'), song('en2', 'English two', 'B')];
  const hindi = [song('hi1', 'Hindi one', 'C'), song('hi2', 'Hindi two', 'D')];
  const pools = [english, hindi, [english[0]]];
  assert.deepEqual(interleaveCharts(pools).map(s => s.id), ['en1', 'hi1', 'en2', 'hi2']);
  assert.deepEqual(english.map(s => s.id), ['en1', 'en2']);
  assert.deepEqual(interleaveCharts([]), []);
});

test('Mix reads playable multilingual singles and play counts from both catalogue formats', async () => {
  const row = (await directPayload([original]).json()).results[0];
  row.type = 'song';
  row.play_count = '253128';
  row.more_info.release_date = '2026-11-30';
  const api = loader({ bases: 'https://mirror.example/api', fetch: async (url, options) => {
    if (new URL(url).hostname === 'mirror.example') {
      return Response.json({ data: { results: [{ ...raw(original), year: 2026, releaseDate: '2026-11-30', playCount: 253128 }] } });
    }
    assert.match(options.headers.Cookie, /malayalam/);
    assert.match(options.headers.Cookie, /telugu/);
    return Response.json({ new_trending: [row], new_albums: [row, { ...row, type: 'album' }, { type: 'song' }] });
  } })('lib/saavn.ts');
  const { trending, releases } = await api.getMixHighlights();
  const mirror = await api.searchSongs('test', 10, 1, { quality: false });
  assert.equal(releases.length, 1);
  assert.equal(mirror.songs[0].year, '2026');
  for (const track of [trending[0], releases[0], mirror.songs[0]]) {
    assert.equal(track.playCount, 253128);
    assert.equal(track.releaseDate, '2026-11-30');
  }
});

test('Mix ranks current chart hits above lifetime plays and features a new single and a popular recent hit', () => {
  const load = loader();
  const { rankTrendingMix } = load('lib/trending-mix.ts');
  const { pickFreshTrending } = load('lib/feed-mix.ts');
  const now = Date.parse('2026-12-13');
  const track = (id, language, releaseDate, playCount) => ({
    ...song(id, id, id), language, releaseDate, playCount,
  });
  const classic = track('classic', 'english', '2012-01-01', 900000000);
  const leader = track('leader', 'tamil', '2026-11-10', 4000000);
  const hit = track('hit', 'malayalam', '2026-09-10', 9000000);
  const single = track('single', 'telugu', '2026-12-11', 8000);
  const future = track('future', 'hindi', '2027-01-01', 99999999);
  const ranked = rankTrendingMix([[classic], [leader, hit]], {
    trending: [leader], releases: [single, future, classic],
  }, now);
  assert.equal(ranked[0].id, 'leader');
  assert.equal(ranked.length, 4);
  assert.deepEqual(pickFreshTrending(ranked, [], 4, now).map(s => s.id), ['leader', 'single', 'hit', 'classic']);
  assert.equal(pickFreshTrending(ranked, ['leader'], 3, now).some(s => s.id === 'leader'), false);
  assert.deepEqual(rankTrendingMix([], { trending: [], releases: [single, future, classic] }, now), [single]);
});

test('Mix gives discovery spots to strong picks and falls back to ranked songs without charts', () => {
  const load = loader();
  const { mixCandidates } = load('lib/feed-mix.ts');
  const { selectDiscoveryTracks } = load('lib/discovery-feed.ts');
  const now = Date.parse('2026-12-13');
  const charts = Array.from({ length: 12 }, (_, n) => song('c' + n, 'Track ' + n, 'Artist ' + n, 'Album ' + n));
  const old = { ...song('old', 'Old', 'A', 'Old'), playCount: 3 };
  const fresh = { ...song('fresh', 'Fresh', 'B', 'Fresh'), releaseDate: '2026-12-12' };
  const popular = { ...song('popular', 'Popular', 'C', 'Popular'), language: 'french', playCount: 3000000 };
  const discovery = [old, popular, fresh];
  const first = selectDiscoveryTracks(mixCandidates(discovery, charts, [], 10, now), 10);
  assert.deepEqual(first.slice(0, 7), charts.slice(0, 7));
  assert.deepEqual(first.slice(7), [fresh, popular, charts[7]]);
  assert.deepEqual(mixCandidates(discovery, [], [], 10, now), [fresh, popular, old]);
  assert.deepEqual(discovery, [old, popular, fresh]);
});

test('Mix chart requests are shared, cached, and tolerate a missing chart and release feed', async () => {
  let calls = 0;
  let highlights = 0;
  const { dedupeSongs } = loader()('lib/saavn.ts');
  const { getTrendingMix } = loader({ mocks: { '@/lib/saavn': {
    dedupeSongs,
    getMixHighlights: async () => { highlights++; throw new Error('Unavailable'); },
    getPlaylistDetail: async id => {
      calls++;
      if (id === '1134651042') throw new Error('Temporarily down');
      return { songs: [song(id, `Chart ${id}`, `Artist ${id}`)] };
    },
  } } })('lib/trending-mix.ts');
  const [first, second] = await Promise.all([getTrendingMix(), getTrendingMix()]);
  assert.equal(calls, 4);
  assert.equal(first.length, 3);
  assert.deepEqual(first, second);
  assert.deepEqual(await getTrendingMix(), first);
  assert.equal(calls, 4);
  assert.equal(highlights, 1);
});

test('refreshing Trending Mix changes the selection without losing language variety', () => {
  const { pickFreshTrending, readMixHistory } = loader()('lib/feed-mix.ts');
  const pool = ['english', 'hindi', 'tamil', 'malayalam'].flatMap(language =>
    Array.from({ length: 8 }, (_, index) => ({ ...song(`${language}${index}`, `${language} ${index}`, `Artist ${index}`), language }))
  );
  const first = pickFreshTrending(pool, [], 10);
  const history = JSON.stringify(first.map(song => song.id));
  const next = pickFreshTrending(pool, readMixHistory(history), 10);
  assert.equal(first.length, 10);
  assert.equal(next.length, 10);
  assert.ok(next.every(song => !first.some(previous => previous.id === song.id)));
  assert.equal(new Set(next.map(song => song.language)).size, 4);
  assert.deepEqual(readMixHistory('invalid'), []);
  assert.deepEqual(readMixHistory('{}'), []);
  assert.equal(pickFreshTrending(pool.slice(0, 2), pool.map(song => song.id), 10).length, 2);
});

test('discovery promotes originals, spreads artists and skips unusable sources', () => {
  const { selectDiscoveryTracks } = loader()('lib/discovery-feed.ts');
  const sample = (id, title, artist) => ({ ...song(id, title, artist), album: title });
  const tracks = [
    sample('remix', 'Kalyani (Remix)', 'Artist A'), sample('1', 'Kalyani', 'Artist A'),
    sample('2', 'Another song', 'Artist A'), sample('3', 'Other artist', 'Artist B'),
    { ...sample('4', 'Dead link', 'Artist C'), streamUrl: '' },
    sample('5', 'Kalyani', 'Artist A, Guest'), sample('6', 'Recent song', 'Artist D'),
  ];
  assert.deepEqual(selectDiscoveryTracks(tracks, 3, ['6']).map(s => s.id), ['1', '3', '2']);
});

test('recovery exhausts distinct encodes before refreshing the exact recording once', async () => {
  const {createStreamRecovery} = loader()('lib/stream-recovery.ts');
  let lookups = 0;
  const next = createStreamRecovery({id:'song1', streamUrl:'https://cdn/320',
    streamAlternates:['https://cdn/320', 'https://cdn/160', 'https://cdn/96']}, async id => {
    assert.equal(id,'song1'); lookups++; return ['https://cdn/160','https://cdn/fresh'];
  });
  assert.deepEqual(await Promise.all([next(),next()]), ['https://cdn/160','https://cdn/160']);
  assert.equal(await next(),'https://cdn/96'); assert.equal(lookups,0);
  assert.equal(await next(),'https://cdn/fresh'); assert.equal(await next(),null); assert.equal(lookups,1);
});

test('shared links keep recording credits and musical variants', async () => {
  const spotifyId = '4uLU6hMCjMI75M1A2tKUQC';
  const embed = { gql_data: { shortcode_media: { clips_music_attribution_info: {
    song_name: 'Deva Deva (Reprise)', artist_name: 'Arijit Singh',
  } } } };
  const route = loader({ fetch: async url => {
    if (url.startsWith('https://www.youtube.com/oembed?'))
      return Response.json({ title: 'Artist — Halo (Acoustic) [Official Video]', author_name: 'ArtistVEVO' });
    if (url === 'https://www.instagram.com/reel/Example123/embed/')
      return new Response('<script>init(' + JSON.stringify({ contextJSON: JSON.stringify(embed) }) + ')</script>');
    if (url === 'https://spotify.link/short') return Response.redirect('https://open.spotify.com/intl-de/track/' + spotifyId);
    if (url === 'https://open.spotify.com/embed/track/' + spotifyId) {
      const entity = { type: 'track', title: 'Halo', artists: [{ name: 'Beyoncé' }] };
      return new Response('<script id="__NEXT_DATA__">' + JSON.stringify({ props: { pageProps: { state: { data: { entity } } } } }) + '</script>');
    }
    throw Error('Unexpected URL');
  } })('app/api/music/link-search/route.ts');
  for (const [source, url, query] of [
    ['youtube', 'https://youtu.be/dQw4w9WgXcQ?si=test', 'Halo (Acoustic) by Artist'],
    ['instagram', 'instagram.com/reels/Example123/?igsh=tracking', 'Deva Deva (Reprise) by Arijit Singh'],
    ['spotify', 'https://spotify.link/short', 'Halo by Beyoncé'],
  ]) {
    const reply = await route.POST(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ source, url }) }));
    assert.equal(reply.status, 200);
    assert.equal((await reply.json()).query, query);
  }
});

test('link search rejects unrelated hosts, playlist links and off-platform redirects', async () => {
  const calls = [];
  const route = loader({ fetch: async url => {
    calls.push(url);
    return Response.redirect('https://example.org/track');
  } })('app/api/music/link-search/route.ts');
  for (const [source, url, status] of [
    ['youtube', 'https://example.org/watch?v=dQw4w9WgXcQ', 400],
    ['youtube', 'https://www.youtube.com/playlist?list=123', 400],
    ['spotify', 'https://spotify.link/short', 422],
  ]) {
    assert.equal((await route.POST(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ source, url }) }))).status, status);
  }
  assert.deepEqual(calls, ['https://spotify.link/short']);
});

test('a temporary provider error retries metadata lookup for the same link', async () => {
  let attempts = 0;
  const route = loader({ fetch: async () => ++attempts === 1
    ? new Response(null, { status: 503 })
    : Response.json({ title: 'Time', author_name: 'Pink Floyd - Topic' })
  })('app/api/music/link-search/route.ts');
  const reply = await route.POST(new Request('https://app.test/', { method: 'POST',
    body: JSON.stringify({ source: 'youtube', url: 'https://music.youtube.com/watch?v=abcdefghijk' }) }));
  assert.equal((await reply.json()).query, 'Time by Pink Floyd');
  assert.equal(attempts, 2);
});

test('Spotify uses the public track credits when the embed fails, then reuses the identification', async () => {
  const url = 'https://open.spotify.com/track/7df3XLfTBrmkBZy9veWHyg';
  const calls = [];
  const { POST } = loader({ fetch: async endpoint => {
    calls.push(endpoint);
    if (endpoint.includes('/embed/')) throw new TypeError('fetch failed');
    assert.equal(endpoint, url);
    return new Response('<meta property="og:type" content="music.song"><meta content="Mayonaka no Door~stay with me - classic" property="og:title"><meta property="og:description" content="Miki Matsubara · Stay with me · Song · 2025">');
  } })('app/api/music/link-search/route.ts');
  for (const link of [url + '?si=1bd466e68ff6400f', url]) {
    const response = await POST(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({ source: 'spotify', url: link }) }));
    assert.deepEqual(await response.json(), { query: 'Mayonaka no Door~stay with me - classic by Miki Matsubara', sourceUrl: url });
  }
  assert.equal(calls.length, 2);
});

test('YouTube recovers from a non-JSON embed response using its canonical video link', async () => {
  const { POST } = loader({ fetch: async endpoint => {
    if (endpoint.startsWith('https://www.youtube.com/oembed?')) return new Response('<html>Unavailable</html>');
    const fallback = new URL(endpoint);
    assert.equal(fallback.origin, 'https://noembed.com');
    assert.equal(fallback.searchParams.get('url'), 'https://www.youtube.com/watch?v=abcdefghijk');
    return Response.json({ title: 'Time', author_name: 'Pink Floyd - Topic' });
  } })('app/api/music/link-search/route.ts');
  const response = await POST(new Request('https://app.test/', { method: 'POST',
    body: JSON.stringify({ source: 'youtube', url: 'https://youtu.be/abcdefghijk/?si=123' }) }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).query, 'Time by Pink Floyd');
});

test('cold Spotify lookups use an independent listing only when it identifies the same track', async () => {
  const id = '7df3XLfTBrmkBZy9veWHyg';
  const url = 'https://open.spotify.com/track/' + id;
  for (const listedId of [id, 'unrelated']) {
    const { POST } = loader({ fetch: async (endpoint, init) => {
      if (new URL(endpoint).hostname === 'open.spotify.com') throw new TypeError('fetch failed');
      assert.equal(endpoint, 'https://song.link/s/' + id);
      assert.equal(init.headers.Accept, 'text/html');
      const pageData = { entityUniqueId: 'spotify|song|' + listedId,
        entityData: { title: 'Mayonaka no Door~stay with me - classic', artistName: 'Miki Matsubara' } };
      return new Response('<script id="__NEXT_DATA__">' + JSON.stringify({ props: { pageProps: { pageData } } }) + '</script>');
    } })('app/api/music/link-search/route.ts');
    const reply = await POST(new Request('https://app.test/', { method: 'POST',
      body: JSON.stringify({ source: 'spotify', url: url + '?si=8f373ec5090a4db3' }) }));
    if (listedId === id) {
      assert.equal(reply.status, 200);
      assert.deepEqual(await reply.json(), { query: 'Mayonaka no Door~stay with me - classic by Miki Matsubara', sourceUrl: url });
    } else {
      assert.equal(reply.status, 503);
    }
  }
});

test('YouTube displays the song name and uses artist credits only for catalogue matching', async () => {
  const cases = [
    ['Illuminati 4K Video Song | Aavesham | Cast', 'Music Label', 'Illuminati'],
    ['4K Video Song | ആവേശം', 'Music Label', 'ആവേശം'],
    ['Film | Kanmani (Acoustic) Full HD Video Song', 'Music Label', 'Kanmani (Acoustic)'],
    ['4K Video Song: Song 2', 'Music Label', 'Song 2'],
    ['கண்மணி [4K Video Song]｜Film', 'Music Label', 'கண்மணி'],
    ['Artist — Video Games (Acoustic) [Official Music Video]', 'ArtistVEVO', 'Video Games (Acoustic)', 'Artist'],
    ['Lyrics to Go', 'Music Label', 'Lyrics to Go'],
    ['Video Killed the Radio Star', 'Music Label', 'Video Killed the Radio Star'],
    ['4K Video Song', 'Music Label', null],
  ];
  for (const [title, author_name, displayTitle, artist] of cases) {
    const { POST } = loader({ fetch: async () => Response.json({ title, author_name }) })('app/api/music/link-search/route.ts');
    const request = () => new Request('https://app.test/', { method: 'POST',
      body: JSON.stringify({ source: 'youtube', url: 'https://youtu.be/abcdefghijk' }) });
    const response = await POST(request());
    if (!displayTitle) { assert.equal(response.status, 422); continue; }
    const data = await response.json();
    assert.equal(data.displayTitle, displayTitle, title);
    assert.equal(data.query, artist ? displayTitle + ' by ' + artist : displayTitle);
    assert.deepEqual(await (await POST(request())).json(), data);
  }
});

test('uncredited Reels fingerprint only the audio from the requested public post', async () => {
  const code = 'De2YmeaiaMQ';
  const url = 'https://www.instagram.com/reel/' + code + '/';
  const audio = 'https://scontent.cdninstagram.com/sample.m4a?a=1&b=2';
  const manifest = '<MPD><AdaptationSet contentType="video"><BaseURL>https://scontent.cdninstagram.com/video</BaseURL></AdaptationSet>' +
    '<AdaptationSet contentType="audio"><Representation><BaseURL>' + audio.replace('&', '&amp;') +
    '</BaseURL></Representation></AdaptationSet></MPD>';
  const media = { code, clips_metadata: { original_sound_info: { original_audio_title: 'Original audio' } },
    video_dash_manifest: manifest };
  const related = { ...media, code: 'OtherReel', clips_metadata: { music_info: { music_asset_info: { title: 'Unrelated' } } } };
  const embed = { gql_data: { shortcode_media: { clips_music_attribution_info: { song_name: 'Original audio', artist_name: 'uploader' } } } };
  class NoMatchesFoundError extends Error {}
  class ShazamNetworkError extends Error {}
  for (const expected of [200, 422, 503]) {
    const calls = [];
    const windows = [];
    class Shazam {
      async recognize(bytes, { seconds }) {
        assert.deepEqual([...bytes], [1, 4]);
        windows.push(seconds);
        if (expected === 422) throw new NoMatchesFoundError();
        if (expected === 503) throw new ShazamNetworkError();
        return { track: { title: 'Montagem Vois (Slowed)', subtitle: 'fatit' } };
      }
    }
    const { POST } = loader({ mocks: { 'shazamio-api': { Shazam, NoMatchesFoundError, ShazamNetworkError } },
      fetch: async target => {
        calls.push(target);
        if (target === url + 'embed/') return new Response(JSON.stringify({ contextJSON: JSON.stringify(embed) }));
        if (target === url) return new Response('<script type="application/json">' + JSON.stringify([related, media]) + '</script>');
        if (target === audio) return new Response(Uint8Array.of(1, 4));
        throw new Error('Unexpected request');
      },
    })('app/api/music/link-search/route.ts');
    const reply = await POST(new Request('https://app.test/', { method: 'POST', body: JSON.stringify({
      source: 'instagram', url: url + '?utm_source=ig_web_copy_link&bqrl=tracking',
    }) }));
    assert.equal(reply.status, expected);
    const data = await reply.json();
    if (expected === 200) assert.equal(data.query, 'Montagem Vois (Slowed) by fatit');
    if (expected === 422) assert.match(data.error, /No song matched/);
    assert.deepEqual(windows, expected === 422 ? [12, 24] : [12]);
    assert.deepEqual(calls, [url + 'embed/', url, audio]);
  }
});

test('Reel recognition ignores muted audio and off-platform media URLs', () => {
  const { reelAudioUrl } = loader()('lib/instagram-reel.ts');
  const media = url => ({ video_dash_manifest: '<AdaptationSet contentType="audio"><BaseURL>' + url + '</BaseURL></AdaptationSet>' });
  for (const url of ['http://s.fbcdn.net/a', 'https://fbcdn.net.example/a', 'https://s.fbcdn.net:8080/a'])
    assert.equal(reelAudioUrl(media(url)), undefined);
  assert.equal(reelAudioUrl({ ...media('https://s.fbcdn.net/a'), clips_metadata: { original_sound_info: { should_mute_audio: true } } }), undefined);
});

test('link lookup bounds the request body before contacting a provider', async () => {
  let calls = 0;
  const { POST } = loader({ fetch: async () => { calls++; } })('app/api/music/link-search/route.ts');
  const response = await POST(new Request('https://app.test/', {
    method: 'POST', body: JSON.stringify({
      source: 'youtube', url: 'https://youtu.be/abcdefghijk', extra: 'a'.repeat(17000),
    }),
  }));
  assert.equal(response.status, 400);
  assert.equal(calls, 0);
});

test('account errors keep status and known fields without forwarding diagnostics', async () => {
  const internal = 'PRIVATE_TEST_KEY=do-not-display';
  for (const status of [401, 403, 422, 429, 503]) {
    const { apiFetch, ApiError } = loader({ fetch: async () => Response.json({
      error: internal, details: [{ path: 'body.email', message: internal }, { path: internal, message: internal }],
    }, { status }) })('lib/api.ts');
    await assert.rejects(apiFetch('/api/auth/login', { auth: false }), error => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.status, status);
      assert.ok(!error.message.includes(internal));
      assert.ok(!JSON.stringify(error).includes(internal));
      if (status === 422) assert.deepEqual(error.details, [{ path: 'body.email', message: 'Enter a valid email address.' }]);
      return true;
    });
  }
});

test('session bootstrap hides transport failures and account requests cannot change origin', async () => {
  let calls = 0;
  const { apiFetch } = loader({ fetch: async () => { calls++; throw new Error('PRIVATE_TEST_KEY'); } })('lib/api.ts');
  for (const path of ['https://other.test/api/auth', '//other.test/api/', '/api/../page']) {
    await assert.rejects(apiFetch(path));
  }
  assert.equal(calls, 0);
  await assert.rejects(apiFetch('/api/auth/register', { method: 'POST' }), /Check your connection/);
  assert.equal(calls, 1);
});

test('intimate image requests trigger the chat warning on sends, edits and media checks', async () => {
  const { apiFetch, ChatSafetyError } = loader({ fetch: async () => Response.json({
    safety: 'intimate_request', error: 'PRIVATE_TEST_KEY',
  }, { status: 422 }) })('lib/api.ts');
  for (const path of ['/api/community/message', '/api/community/message/edit', '/api/media/complete']) {
    await assert.rejects(apiFetch(path), error => {
      assert.ok(error instanceof ChatSafetyError);
      assert.equal(error.reason, 'intimate_request');
      assert.match(error.message, /intimate photos or videos/);
      assert.doesNotMatch(error.message, /PRIVATE_TEST_KEY/);
      return true;
    });
  }
});

test('a blocked media upload explains the bare chest rule without exposing scanner details', async () => {
  const { apiFetch, ChatSafetyError } = loader({ fetch: async () => Response.json({
    safety: 'explicit_media', error: 'PRIVATE_TEST_KEY',
  }, { status: 422 }) })('lib/api.ts');
  await assert.rejects(apiFetch('/api/media/complete'), error => {
    assert.ok(error instanceof ChatSafetyError);
    assert.equal(error.status, 422);
    assert.equal(error.reason, 'explicit_media');
    assert.match(error.message, /nudity or a bare chest/);
    assert.doesNotMatch(error.message, /PRIVATE_TEST_KEY/);
    return true;
  });
});

test('chat warnings use public reasons and never render raw provider diagnostics', async () => {
  const load = loader({ fetch: async () => Response.json({
    safety: 'private_details', error: 'PRIVATE_TEST_KEY',
  }, { status: 422 }) });
  const { apiFetch, ChatSafetyError } = load('lib/api.ts');
  await assert.rejects(apiFetch('/api/community/message'), error => {
    assert.ok(error instanceof ChatSafetyError);
    assert.equal(error.reason, 'private_details');
    assert.match(error.message, /one-time codes/);
    assert.doesNotMatch(error.message, /PRIVATE_TEST_KEY/);
    return true;
  });
  await assert.rejects(apiFetch('/api/auth/login'), error => !(error instanceof ChatSafetyError));
});

test('playlist recommendations and Explore share regional languages, country names and a worldwide fallback', () => {
  const { regionalPlaylistQueries } = loader()('lib/regional-catalogues.ts');
  assert.deepEqual(regionalPlaylistQueries({ country: 'IN', state: 'IN-KL', name: 'Kerala' }), ['Malayalam']);
  assert.deepEqual(regionalPlaylistQueries({ country: 'IN', state: 'IN-TG', name: 'Telangana' }), ['Telugu', 'Urdu']);
  assert.deepEqual(regionalPlaylistQueries({ country: 'BR', name: 'Brazil' }), ['Brazil']);
  assert.deepEqual(regionalPlaylistQueries(null), []);
});

test('playlist pages reach the final result with high-resolution artwork and the original cover as backup', async () => {
  const calls = [];
  const thumbnail = 'https://c.saavncdn.com/editorial/list_150x150.jpg?v=4';
  const { GET } = loader({ fetch: async url => {
    calls.push(url.searchParams);
    return Response.json({ total: 49, results: [
      { id: 'last', title: 'Rock &amp;amp; Roll', image: thumbnail, more_info: { song_count: '17', language: 'english' } },
    ] });
  } })('app/api/music/playlists/route.ts');
  const get = params => GET(new Request('https://app.example/api/music/playlists?' + params));
  const last = await (await get('q=rock&page=3&limit=24')).json();
  assert.equal(calls[0].get('q'), 'rock');
  assert.equal(calls[0].get('p'), '3');
  assert.equal(calls[0].get('n'), '24');
  assert.equal(last.total, 49);
  assert.equal(last.hasMore, false);
  assert.deepEqual(last.playlists[0], {
    id: 'last', title: 'Rock & Roll', image: thumbnail.replace('150x150', '500x500'), imageFallback: thumbnail,
    language: 'english', pageUrl: '', songCount: 17,
  });
  assert.equal((await (await get('q=rock&limit=6&page=2')).json()).hasMore, true);
  assert.equal(calls[1].get('n'), '6');
  for (const invalid of ['q=rock&page=0', 'q=rock&page=1.5', 'q=rock&limit=10000', 'q=']) {
    assert.equal((await get(invalid)).status, 400);
  }
  assert.equal(calls.length, 2);
});

test('featured playlists use the multilingual feed and its last-page flag without guessing a total', async () => {
  const calls = [];
  const { GET } = loader({ fetch: async (url, options) => {
    calls.push([url.searchParams, options.headers.Cookie]);
    return Response.json({ data: [{ id: 'p1', title: 'Featured', subtitle: '12 Followers' }],
      last_page: url.searchParams.get('p') === '2' });
  } })('app/api/music/playlists/route.ts');
  for (const page of [1, 2]) {
    const response = await GET(new Request('https://app.example/api/music/playlists?mode=featured&page=' + page));
    const result = await response.json();
    assert.equal(result.hasMore, page === 1);
    assert.equal(result.total, undefined);
    assert.equal(result.playlists[0].songCount, 0);
  }
  assert.equal(calls[0][0].get('__call'), 'content.getFeaturedPlaylists');
  assert.match(calls[0][1], /malayalam/);
  assert.match(calls[0][1], /english/);
});

test('playlist mirrors receive the page and the highest available image tier wins regardless of order', async () => {
  const calls = [];
  const api = loader({ bases: 'https://mirror.example', fetch: async url => {
    calls.push(new URL(url));
    return Response.json({ success: true, data: { total: '75', results: [
      { id: 77, name: 'Jazz', image: [
        { quality: '1000x1000', url: 'https://cdn.example/full.jpg' },
        { quality: '150x150', link: 'https://cdn.example/small.jpg' },
        { quality: '500x500', url: 'https://cdn.example/medium.jpg' },
      ] },
    ] } });
  } })('lib/saavn.ts');
  const result = await api.searchPlaylists('Jazz', 24, 2);
  assert.equal(calls[0].searchParams.get('page'), '2');
  assert.equal(result.hasMore, true);
  assert.equal(result.total, 75);
  assert.equal(result.playlists[0].id, '77');
  assert.equal(result.playlists[0].image, 'https://cdn.example/full.jpg');
  assert.equal(result.playlists[0].imageFallback, 'https://cdn.example/medium.jpg');
});

test('playlist detail retrieves missing IDs in batches and restores playlist order', async () => {
  const ids = Array.from({ length: 104 }, (_, i) => 'track' + i);
  const rows = (await directPayload(ids.map(id => song(id, id))).json()).results;
  const lookups = [];
  const api = loader({ fetch: async url => {
    if (url.searchParams.get('__call') === 'playlist.getDetails') {
      return Response.json({ title: 'Long playlist', list: rows.slice(0, 50), list_count: '50',
        more_info: { contents: ids.join(',') } });
    }
    const requested = url.searchParams.get('pids').split(',');
    lookups.push(requested.length);
    return Response.json({ songs: rows.filter(row => requested.includes(row.id)).reverse() });
  } })('lib/saavn.ts');
  const details = await api.getPlaylistDetail('long');
  assert.deepEqual(lookups, [50, 4]);
  assert.equal(details.songCount, ids.length);
  assert.deepEqual(details.songs.map(track => track.id), ids);
});

test('a playlist mirror repeating pages stops without duplicating songs', async () => {
  const pages = [];
  const api = loader({ bases: 'https://mirror.example', fetch: async url => {
    const page = new URL(url).searchParams.get('page');
    pages.push(page);
    const tracks = page === '1' ? [song('one'), song('two')] : [song('three')];
    return Response.json({ data: { id: 'playlist', name: 'Test', songCount: 4, songs: tracks.map(raw) } });
  } })('lib/saavn.ts');
  const details = await api.getPlaylistDetail('playlist');
  assert.deepEqual(pages, ['1', '2', '3']);
  assert.deepEqual(details.songs.map(track => track.id), ['one', 'two', 'three']);
});

test('Quick access uses positive listening history without repeating the selected catalogue', () => {
  const { personalPlaylistQuery } = loader()('lib/playlist-recommendations.ts');
  const profile = {
    topArtists: [{ name: 'Arijit Singh', score: 9 }], language: 'malayalam',
    seeds: [{ song: { artist: 'A. R. Rahman, Shreya Ghoshal' } }], vibe: { label: 'Romantic' },
  };
  assert.equal(personalPlaylistQuery(profile, 'Malayalam'), 'Arijit Singh');
  assert.equal(personalPlaylistQuery({ ...profile, topArtists: [{ name: 'Skipped', score: -1 }] }, ''), 'A. R. Rahman');
  const languageOnly = { ...profile, seeds: [], topArtists: [] };
  assert.equal(personalPlaylistQuery(languageOnly, ''), 'malayalam');
  assert.equal(personalPlaylistQuery(languageOnly, 'Malayalam'), 'Romantic');
  assert.equal(personalPlaylistQuery({ ...languageOnly, vibe: null }, 'Malayalam'), null);
  assert.equal(personalPlaylistQuery(null, ''), null);
});

test('Quick access alternates distinct playlists and fills up to six from either source', () => {
  const { mixPlaylistPicks } = loader()('lib/playlist-recommendations.ts');
  const rows = (...ids) => ids.map(id => ({ id }));
  assert.deepEqual(mixPlaylistPicks(rows(1, 2, 3, 4), rows(5, 2, 6, 7)), rows(1, 5, 2, 3, 6, 4));
  assert.deepEqual(mixPlaylistPicks([], rows(5, 5, 6)), rows(5, 6));
  assert.deepEqual(mixPlaylistPicks(rows(1, 2), []), rows(1, 2));
  assert.deepEqual(mixPlaylistPicks([], []), []);
});

const spotifyPlaylistId = '37i9dQZEVXbMDoHDwVN2tF';
const spotifyPlaylistUrl = 'https://open.spotify.com/playlist/' + spotifyPlaylistId;
const spotifyTrackId = '4uLU6hMCjMI75M1A2tKUQC';
const spotifyEntry = { uri: 'spotify:track:' + spotifyTrackId, title: original.title, artist: original.artist, duration: 290 };
const spotifyCredentials = { SPOTIFY_CLIENT_ID: 'app-id', SPOTIFY_CLIENT_SECRET: 'app-secret' };

function spotifyLookup(fetch, env) {
  const { POST } = loader({ fetch, env })('app/api/music/link-search/route.ts');
  return (url = spotifyPlaylistUrl) => POST(new Request('https://app.example/api/music/link-search', {
    method: 'POST', body: JSON.stringify({ source: 'spotify', url }),
  }));
}
function embedPlaylist(id, tracks) {
  const entity = { type: 'playlist', id, uri: 'spotify:playlist:' + id, title: 'My mix', subtitle: 'Listener',
    coverArt: { sources: [{ url: 'https://i.scdn.co/image/cover' }] }, trackList: tracks };
  const data = { props: { pageProps: { state: { data: { entity } } } } };
  return new Response('<script id="__NEXT_DATA__" type="application/json">' + JSON.stringify(data) + '</script>');
}
function publicPlaylist(total) {
  const uri = 'spotify:playlist:' + spotifyPlaylistId;
  const data = { uri: spotifyEntry.uri, identityTrait: { name: spotifyEntry.title, contributors: { items: [{ name: original.artist }] } },
    consumptionExperienceTrait: { duration: { seconds: 290 } } };
  const list = { uri, name: 'My mix', content: { totalCount: total, items: [{ itemV3: { data } }] } };
  const json = JSON.stringify({ entities: { items: { [uri]: list } } });
  return new Response('<script id="initialState">' + Buffer.from(json).toString('base64') + '</script>');
}

test('Spotify playlist links lose tracking and cannot fall through to single-track lookup', async () => {
  const { spotifyLink, spotifyTrackUrl } = loader()('lib/spotify-track-link.ts');
  for (const input of [spotifyPlaylistUrl + '?si=secret#abc', 'spotify:playlist:' + spotifyPlaylistId,
    'open.spotify.com/intl-en/embed/playlist/' + spotifyPlaylistId, 'https://open.spotify.com/user/j/playlist/' + spotifyPlaylistId + '/']) {
    assert.deepEqual(spotifyLink(input), { kind: 'playlist', id: spotifyPlaylistId, url: spotifyPlaylistUrl });
    assert.equal(spotifyTrackUrl(input), null);
  }
  let calls = 0;
  const lookup = spotifyLookup(async () => { calls++; });
  for (const input of [spotifyPlaylistUrl + '/track', spotifyPlaylistUrl.slice(0, -1), spotifyPlaylistUrl.replace('open.', 'fake@open.'),
    spotifyPlaylistUrl.replace('.com', '.com.evil.test'), spotifyPlaylistUrl.replace('.com', '.com:4444')]) {
    assert.equal((await lookup(input)).status, 400);
  }
  assert.equal(calls, 0);
});

test('short links resolve to the matching public playlist with counts, repeats and unavailable slots preserved', async () => {
  const calls = [];
  const track = { ...spotifyEntry, subtitle: original.artist, duration: 290000 };
  const lookup = spotifyLookup(async url => {
    calls.push(url);
    if (url === 'https://spotify.link/mix') return Response.redirect(spotifyPlaylistUrl + '?si=secret');
    if (url === spotifyPlaylistUrl) return publicPlaylist(131);
    if (url.startsWith('http://localhost:5000/')) return new Response(null, { status: 204 });
    return embedPlaylist(spotifyPlaylistId, [track, null, track]);
  });
  const response = await lookup('https://spotify.link/mix');
  const data = await response.json();
  assert.equal(data.kind, 'playlist');
  assert.equal(data.sourceUrl, spotifyPlaylistUrl);
  assert.equal(data.query, undefined);
  assert.deepEqual(calls, ['https://spotify.link/mix', spotifyPlaylistUrl, 'https://open.spotify.com/embed/playlist/' + spotifyPlaylistId,
    'http://localhost:5000/api/music/spotify/playlist/' + spotifyPlaylistId]);
  assert.deepEqual(data.playlist, { id: spotifyPlaylistId, title: 'My mix', owner: 'Listener', total: 131,
    image: 'https://i.scdn.co/image/cover', tracks: [spotifyEntry, { uri: '', title: 'Unavailable track', artist: '', duration: 0 }, spotifyEntry] });
});

test('Spotify API pagination handles old and new fields and never follows a foreign next link', async () => {
  for (const field of ['tracks', 'items']) {
    const calls = [];
    const track = { uri: spotifyEntry.uri, name: original.title, artists: [{ name: original.artist }], duration_ms: 290000 };
    const row = { [field.slice(0, -1)]: track };
    const api = 'https://api.spotify.com/v1/playlists/' + spotifyPlaylistId;
    const lookup = spotifyLookup(async (url, init) => {
      calls.push([url, init.headers.Authorization]);
      if (url.includes('accounts.spotify.com')) return Response.json({ access_token: 'token', expires_in: 3600 });
      if (url === api) return Response.json({ id: spotifyPlaylistId, name: 'Exact', [field]: {
        items: [row], total: 3, next: 'https://evil.example/leak',
      } });
      return Response.json({ items: [null, row], offset: 1, total: 3, next: null });
    }, spotifyCredentials);
    const result = await (await lookup()).json();
    assert.deepEqual(calls, [
      ['https://accounts.spotify.com/api/token', 'Basic ' + Buffer.from('app-id:app-secret').toString('base64')],
      [api, 'Bearer token'], [api + '/' + field + '?offset=1&limit=50', 'Bearer token'],
    ]);
    assert.equal(result.playlist.title, 'Exact');
    assert.equal(result.playlist.tracks[1].uri, '');
    assert.deepEqual(result.playlist.tracks[2], spotifyEntry);
    assert.doesNotMatch(JSON.stringify(result), /token|app-secret/);
  }
});

test('denied API access falls back to the public page and unrelated or private playlists never become search results', async () => {
  for (const visible of [true, false]) {
    const calls = [];
    const lookup = spotifyLookup(async (url, init) => {
      calls.push([new URL(url).hostname, init.headers.Authorization]);
      if (url.includes('accounts.spotify.com')) return Response.json({ access_token: 'token', expires_in: 3600 });
      if (url.includes('api.spotify.com')) return new Response(null, { status: 403 });
      if (url === spotifyPlaylistUrl) return visible ? publicPlaylist(1) : new Response(null, { status: 404 });
      return embedPlaylist(spotifyTrackId, [spotifyEntry]);
    }, spotifyCredentials);
    const result = await lookup();
    const data = await result.json();
    assert.equal(result.status, 200);
    assert.equal(data.kind, 'playlist');
    assert.equal(data.sourceUrl, spotifyPlaylistUrl);
    assert.equal(data.error, undefined);
    assert.equal(data.query, undefined);
    assert.deepEqual(data.playlist?.tracks, visible ? [spotifyEntry] : undefined);
    assert.ok(calls.filter(([host]) => host === 'open.spotify.com' || host === 'localhost').every(([, auth]) => auth === undefined));
    assert.equal(calls.filter(([host]) => host === 'localhost').length, visible ? 0 : 1);
  }
});

test('a full browser snapshot replaces a limited Spotify preview only when the ID and row count agree', async () => {
  const tracks = Array.from({ length: 103 }, (_, i) => ({ ...spotifyEntry, title: 'Track ' + (i + 1) }));
  const snapshot = { id: spotifyPlaylistId, title: 'Long playlist', total: 103, tracks };
  for (const value of [snapshot, { ...snapshot, id: spotifyTrackId }, { ...snapshot, tracks: tracks.slice(0, 101) }]) {
    const calls = [];
    const lookup = spotifyLookup(async url => {
      calls.push(url);
      if (url === spotifyPlaylistUrl) return publicPlaylist(103);
      if (url.includes('embed/playlist/')) return embedPlaylist(spotifyPlaylistId, tracks.slice(0, 100));
      return Response.json(value);
    }, { NEXT_PUBLIC_API_URL: 'https://account.example/' });
    const { playlist } = await (await lookup()).json();
    assert.equal(calls.at(-1), 'https://account.example/api/music/spotify/playlist/' + spotifyPlaylistId);
    assert.equal(playlist.tracks.length, value === snapshot ? 103 : 100);
    if (value === snapshot) assert.deepEqual(playlist.tracks, tracks);
  }
});

test('playback restores order and only accepts matching artists, titles, versions and runtimes', async () => {
  const { spotifySnapshot } = loader()('lib/spotify-playlist.ts');
  const other = { ...spotifyEntry, uri: 'spotify:track:' + spotifyPlaylistId, title: 'Second' };
  const { songs } = spotifySnapshot({ id: spotifyPlaylistId, tracks: [spotifyEntry, other, spotifyEntry, { ...spotifyEntry, uri: '' }], total: 4 });
  const calls = [];
  const { matchSpotifySongs, spotifyMatch } = loader({ fetch: async url => {
    calls.push(url);
    const second = url.includes('Second');
    if (!second) await new Promise(resolve => setTimeout(resolve, 10));
    return Response.json({ songs: second ? [song('two', 'Second')] : [instrumental, remix, original] });
  } })('lib/spotify-playback.ts');
  assert.equal(spotifyMatch(songs[0], [instrumental, remix, { ...original, duration: 400 },
    { ...original, artist: 'Soundalike' }, { ...original, album: 'Live' }]), null);
  const batches = [];
  const result = await matchSpotifySongs(songs, new AbortController().signal, () => {}, [], new Map(),
    batch => batches.push(...batch.map(item => item.id)));
  assert.equal(calls.length, 2);
  assert.deepEqual(result.map(item => item.id), ['original', 'two', 'original']);
  assert.deepEqual(batches, ['original', 'two', 'original']);
});

const profileId = 'test12profile34public5678';
const profileUrl = 'https://open.spotify.com/user/' + profileId;
function spotifyProfilePage(items, totalCount = items.length, uri = 'spotify:user:' + profileId) {
  const user = { uri, id: profileId, name: 'Independent music', avatar: { sources: [{ url: 'https://i.scdn.co/image/avatar' }] },
    publicPlaylistsV2: { items: items.map(data => ({ data })), totalCount } };
  const json = JSON.stringify({ entities: { items: { ['spotify:user:' + profileId]: user } } });
  return new Response('<script id="initialState" type="text/plain">' + Buffer.from(json).toString('base64') + '</script>');
}
const profilePlaylist = { uri: 'spotify:playlist:' + spotifyPlaylistId, name: 'Indie hits',
  images: { items: [{ sources: [{ url: 'https://mosaic.scdn.co/640/art', width: 640 }] }] } };

test('Spotify user links open the exact public profile, without tracking parameters or unrelated items', async () => {
  const { spotifyLink, spotifyTrackUrl } = loader()('lib/spotify-track-link.ts');
  for (const link of [profileUrl + '?si=personal', 'spotify:user:' + profileId, 'open.spotify.com/intl-en/user/' + profileId + '/playlists/']) {
    assert.deepEqual(spotifyLink(link), { kind: 'user', id: profileId, url: profileUrl });
    assert.equal(spotifyTrackUrl(link), null);
  }
  const calls = [];
  const lookup = spotifyLookup(async url => {
    calls.push(url);
    return spotifyProfilePage([profilePlaylist, null, profilePlaylist, { ...profilePlaylist, uri: 'spotify:track:' + spotifyTrackId }], 1);
  });
  const result = await lookup(profileUrl + '?si=personal');
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { kind: 'profile', sourceUrl: profileUrl, profile: {
    id: profileId, name: 'Independent music', image: 'https://i.scdn.co/image/avatar', total: 1,
    playlists: [{ id: spotifyPlaylistId, title: 'Indie hits', image: 'https://mosaic.scdn.co/640/art' }],
  } });
  for (const invalid of [profileUrl + '/extra', profileUrl + '%2Fplaylist', profileUrl.replace('open.', 'bad@open.'), profileUrl.replace('.com', '.com.other')]) {
    assert.equal((await lookup(invalid)).status, 400);
  }
  assert.deepEqual(calls, [profileUrl]);
  assert.equal(spotifyLink(profileUrl + '/playlist/' + spotifyPlaylistId).kind, 'playlist');
});

test('valid empty Spotify profiles, redirected profiles and inaccessible profiles have distinct results', async () => {
  for (const visible of [true, false]) {
    const lookup = spotifyLookup(async url => url === 'https://spotify.link/profile'
      ? Response.redirect(profileUrl + '?si=private')
      : visible ? spotifyProfilePage([]) : spotifyProfilePage([profilePlaylist], 1, 'spotify:user:wrong'));
    const response = await lookup('https://spotify.link/profile');
    assert.equal(response.status, visible ? 200 : 422);
    const data = await response.json();
    assert.equal(data.kind, 'profile');
    assert.equal(data.sourceUrl, profileUrl);
    assert.deepEqual(data.profile?.playlists, visible ? [] : undefined);
    if (!visible) assert.match(data.error, /profile/);
  }
});

test('incomplete Spotify profile previews keep their order and supplement only public API lists', async () => {
  const calls = [];
  const lookup = spotifyLookup(async url => {
    calls.push(url);
    if (url === profileUrl) return spotifyProfilePage([profilePlaylist], 2);
    if (url.includes('accounts.spotify.com')) return Response.json({ access_token: 'token', expires_in: 3600 });
    if (url.endsWith('offset=0')) return Response.json({ offset: 0, total: 3, next: 'https://evil.example/secret', items: [
      { id: spotifyPlaylistId, public: true, name: 'Duplicate' }, { id: 'x'.repeat(22), public: false, name: 'Private' },
    ] });
    return Response.json({ offset: 2, total: 3, next: null, items: [{ id: 'b'.repeat(22), public: true, name: 'More music' }] });
  }, spotifyCredentials);
  const data = await (await lookup(profileUrl)).json();
  assert.deepEqual(data.profile.playlists.map(p => p.title), ['Indie hits', 'More music']);
  assert.deepEqual(calls.slice(2), [0, 2].map(offset => 'https://api.spotify.com/v1/users/' + profileId + '/playlists?limit=50&offset=' + offset));
});

test('Spotify soundtrack credits and reordered artists resolve without accepting other recordings', () => {
  const { spotifyMatch } = loader()('lib/spotify-playback.ts');
  const source = { ...song('src', 'Theeraa Theeraa - From "Think Originals"', 'Parvatish Pradeep, Muthu'), duration: 254 };
  const same = { ...song('same', 'Theeraa Theeraa (From "Think Originals")', 'Muthu, Parvatish Pradeep'), duration: 254 };
  assert.equal(spotifyMatch(source, [same]), same);
  const reordered = song('reverse', 'Nattamthiri', 'M.H.R, Haniya Nafisa');
  assert.equal(spotifyMatch(song('src', 'Nattamthiri', 'Haniya Nafisa, MHR'), [reordered]), reordered);
  assert.equal(spotifyMatch(source, [
    { ...same, album: 'Dance Remix' }, { ...same, artist: 'Someone else' }, { ...same, duration: 230 },
    { ...same, title: 'Theeraa Theeraa (Live)' }, { ...same, streamUrl: '' },
  ]), null);
});

test('Spotify playback can recover with a title-only lookup, a second artist or a local copy', async () => {
  const { spotifySnapshot } = loader()('lib/spotify-playlist.ts');
  const entries = ['One', 'Two', 'Three', 'Four', 'Five', 'Six'].map((title, index) => ({
    uri: 'spotify:track:' + String(index).repeat(22), title, artist: 'First, Second', duration: 290,
  }));
  const { songs } = spotifySnapshot({ id: spotifyPlaylistId, tracks: entries, total: entries.length });
  const calls = [];
  const { matchSpotifySongs } = loader({ fetch: async url => {
    const q = new URL(url, 'https://app.example').searchParams.get('q');
    calls.push(q);
    if (q.startsWith('Four')) throw new Error('offline');
    const title = { One: 'One', 'Two by Second': 'Two', 'Five by First': 'Five' }[q];
    return Response.json({ songs: title ? [song(title, title, 'Second, First')] : [] });
  } })('lib/spotify-playback.ts');
  const local = { ...song('local', 'Three', 'First'), offline: { kind: 'download', id: 'local' }, streamUrl: '' };
  const chosen = song('chosen', 'Listener choice', 'Artist');
  const result = await matchSpotifySongs(songs, new AbortController().signal, () => {}, [local], new Map([[songs[5].id, chosen]]));
  assert.deepEqual(result.map(s => s.id), ['One', 'Two', 'local', 'Five', 'chosen']);
  assert.ok(calls.includes('One') && calls.includes('Two by Second'));
  assert.ok(calls.every(q => !/Three|Six/.test(q)));
});

test('Spotify profile cards load only the selected playlist by URI for saving in Zyrava', async () => {
  const requests = [];
  const { loadSpotifyCollection } = loader({ fetch: async (url, options) => {
    requests.push([url, JSON.parse(options.body)]);
    return Response.json({ kind: 'playlist', playlist: { id: spotifyPlaylistId, tracks: [spotifyEntry] } });
  } })('lib/spotify-playlist.ts');
  const signal = new AbortController().signal;
  assert.equal((await loadSpotifyCollection(spotifyPlaylistId, signal)).id, spotifyPlaylistId);
  assert.deepEqual(requests[0], ['/api/music/link-search', { source: 'spotify', url: 'spotify:playlist:' + spotifyPlaylistId }]);
  assert.equal(await loadSpotifyCollection(spotifyTrackId, signal), null);
});

test('playlist playback starts before the last match and stops delivering when a different queue takes over', async () => {
  const controller = new AbortController();
  const { spotifySnapshot } = loader()('lib/spotify-playlist.ts');
  const { songs } = spotifySnapshot({ id: spotifyPlaylistId, tracks: [
    spotifyEntry, { ...spotifyEntry, title: 'Second', uri: 'spotify:track:' + spotifyPlaylistId },
  ], total: 2 });
  let release;
  const waiting = new Promise(resolve => { release = resolve; });
  const { matchSpotifySongs } = loader({ fetch: async url => {
    if (url.includes('Second')) await waiting;
    return Response.json({ songs: [original] });
  } })('lib/spotify-playback.ts');
  const delivered = [];
  const pending = matchSpotifySongs(songs, controller.signal, () => {}, [], new Map(), batch => {
    delivered.push(...batch);
    controller.abort();
    release();
  });
  await assert.rejects(pending, { name: 'AbortError' });
  assert.deepEqual(delivered, [original]);
});

const albumId = '0CZe7Dr794Oi6fEFXo1u95';
const albumUrl = 'https://open.spotify.com/album/' + albumId;
const albumTitle = 'Abraham And Lincoln (Original Motion Picture Soundtrack)';

test('Spotify album URLs and URIs retain the album ID and open the public album in order', async () => {
  const { spotifyLink, spotifyTrackUrl } = loader()('lib/spotify-track-link.ts');
  const uri = 'spotify:album:' + albumId;
  for (const input of [albumUrl + '?si=tracking#hash', uri, 'open.spotify.com/intl-en/embed/album/' + albumId + '/']) {
    assert.deepEqual(spotifyLink(input), { kind: 'album', id: albumId, url: albumUrl });
    assert.equal(spotifyTrackUrl(input), null);
  }
  for (const input of [albumUrl.slice(0, -1), albumUrl + '/track', albumUrl.replace('.com', '.com.other.test')]) {
    assert.equal(spotifyLink(input), null);
  }
  const artists = { items: [{ profile: { name: 'Ouseppachan' } }] };
  const items = ['Version, 01', 'Version, 02'].map((name, i) => ({ track: {
    uri: 'spotify:track:' + String(i).repeat(22), name, artists, duration: { totalMilliseconds: 272800 },
  } }));
  const album = { uri, id: albumId, name: albumTitle, artists, date: { year: 2007 },
    tracksV2: { totalCount: 2, items }, coverArt: { sources: [
      { width: 64, url: 'https://i.scdn.co/image/small' }, { width: 640, url: 'https://i.scdn.co/image/full' },
    ] } };
  const state = JSON.stringify({ entities: { items: { [uri]: album } } });
  const calls = [];
  const lookup = spotifyLookup(async url => {
    calls.push(url);
    if (url === albumUrl) return new Response('<script id="initialState">' + Buffer.from(state).toString('base64') + '</script>');
    return embedPlaylist(albumId, [spotifyEntry]);
  });
  const result = await (await lookup(albumUrl + '?si=tracking')).json();
  assert.deepEqual(calls, [albumUrl, 'https://open.spotify.com/embed/album/' + albumId]);
  assert.deepEqual(result, { kind: 'album', sourceUrl: albumUrl, album: {
    id: albumId, title: albumTitle, owner: 'Ouseppachan', year: '2007', image: 'https://i.scdn.co/image/full', total: 2,
    tracks: items.map(({ track }) => ({ uri: track.uri, title: track.name, artist: 'Ouseppachan', duration: 273 })),
  } });
});

test('shared album links use the matching album embed when the public page is unavailable', async () => {
  for (const id of [albumId, spotifyPlaylistId]) {
    const lookup = spotifyLookup(async url => {
      if (url === 'https://spotify.link/album') return Response.redirect(albumUrl + '?si=share');
      if (!url.includes('embed/album/')) return new Response(null, { status: 404 });
      const entity = { type: 'album', id, uri: 'spotify:album:' + id, title: albumTitle, subtitle: 'Ouseppachan',
        visualIdentity: { image: [{ maxWidth: 640, url: 'https://i.scdn.co/image/album' }] },
        trackList: [{ ...spotifyEntry, duration: 290000, subtitle: original.artist }] };
      const data = { props: { pageProps: { state: { data: { entity } } } } };
      return new Response('<script id="__NEXT_DATA__">' + JSON.stringify(data) + '</script>');
    });
    const result = await (await lookup('https://spotify.link/album')).json();
    assert.equal(result.sourceUrl, albumUrl);
    assert.equal(result.kind, 'album');
    if (id !== albumId) assert.equal(result.album, null);
    else {
      assert.deepEqual(result.album.tracks, [spotifyEntry]);
      assert.equal(result.album.image, 'https://i.scdn.co/image/album');
    }
  }
});

test('album API pagination reads unwrapped tracks and keeps disc order on trusted URLs', async () => {
  const api = 'https://api.spotify.com/v1/albums/' + albumId;
  const calls = [];
  const track = { id: spotifyTrackId, type: 'track', name: original.title, artists: [{ name: original.artist }], duration_ms: 290000 };
  const lookup = spotifyLookup(async (url, init) => {
    if (url.includes('accounts.spotify.com')) return Response.json({ access_token: 'token', expires_in: 3600 });
    calls.push([url, init.headers.Authorization]);
    if (url === api) return Response.json({ id: albumId, name: 'Double', release_date: '1996-05-20', artists: track.artists,
      total_tracks: 2, tracks: { items: [{ ...track, disc_number: 1 }], next: 'https://other.test/page' } });
    return Response.json({ total: 2, offset: 1, items: [{ ...track, disc_number: 2, id: spotifyPlaylistId, name: 'Encore' }] });
  }, spotifyCredentials);
  const { album } = await (await lookup('spotify:album:' + albumId)).json();
  assert.deepEqual(calls, [[api, 'Bearer token'], [api + '/tracks?offset=1&limit=50', 'Bearer token']]);
  assert.equal(album.owner, original.artist);
  assert.equal(album.year, '1996');
  assert.deepEqual(album.tracks, [spotifyEntry, { ...spotifyEntry, title: 'Encore', uri: 'spotify:track:' + spotifyPlaylistId }]);
});

test('album playback allows trimmed soundtrack releases while keeping different versions separate', () => {
  const { spotifyMatch } = loader()('lib/spotify-playback.ts');
  const source = song('src', 'Uduraajamukhi - Version, 01', 'Ouseppachan, Manjari', albumTitle);
  const same = { ...song('one', 'Uduraajamukhi (Version, 01)', source.artist, 'Abraham And Lincoln'), duration: 280 };
  const other = { ...same, title: 'Uduraajamukhi (Version, 02)', duration: 290 };
  assert.equal(spotifyMatch(source, [other, same]), same);
  assert.equal(spotifyMatch(source, [other, { ...same, duration: 279 }, { ...same, album: 'Unrelated' },
    { ...same, artist: 'Manjari' }, { ...same, title: 'Uduraajamukhi (Karaoke Version)' }]), null);
});

test('Spotify row artwork follows track URIs across reordered previews, missing rows and repeats', async () => {
  const uri = 'spotify:playlist:' + spotifyPlaylistId;
  const image = 'https://image-cdn-ak.spotifycdn.com/image/row';
  const sources = [{ maxWidth: 64, url: image + '-small' }, { maxWidth: 640, url: image + '-large' },
    { maxWidth: 160, url: 'https://untrusted.example/image' }, { maxWidth: 300, url: image }];
  const data = { name: original.title, uri: spotifyEntry.uri,
    visualIdentityTrait: { squareCoverImage: { image: { data: { sources } } } } };
  const list = { uri, name: 'Mix', content: { totalCount: 4, items: [{ itemV3: { data } }] } };
  const json = JSON.stringify({ entities: { items: { [uri]: list } } });
  const track = { ...spotifyEntry, subtitle: original.artist, duration: 290000 };
  const lookup = spotifyLookup(async url => url === spotifyPlaylistUrl
    ? new Response('<script id="initialState">' + Buffer.from(json).toString('base64') + '</script>')
    : embedPlaylist(spotifyPlaylistId, [{ ...track, uri: 'spotify:track:' + albumId }, track, null, track]));
  const { playlist } = await (await lookup()).json();
  assert.deepEqual(playlist.tracks.map(track => track.image), [undefined, image, undefined, image]);
  const { spotifySnapshot } = loader()('lib/spotify-playlist.ts');
  const { songs } = spotifySnapshot(playlist);
  assert.equal(songs[0].image, playlist.image);
  assert.equal(songs[1].image, image);
  assert.equal(songs[1].imageLarge, playlist.image);
  assert.notEqual(songs[1].id, songs[3].id);
});

test('Spotify row actions find the liked catalogue recording without mistaking a cover or disabled row for a match', () => {
  const { spotifyLibraryMatches } = loader()('lib/spotify-playback.ts');
  const { spotifySnapshot } = loader()('lib/spotify-playlist.ts');
  const { songs } = spotifySnapshot({ id: spotifyPlaylistId, title: 'Mixtape', total: 3,
    tracks: [spotifyEntry, { ...spotifyEntry, uri: '' }, { ...spotifyEntry, title: original.title + ' (Karaoke)' }] });
  const matches = spotifyLibraryMatches(songs, [remix, { ...original, artist: 'Other' }, original]);
  assert.deepEqual([...matches.entries()], [[songs[0].id, original]]);
});
