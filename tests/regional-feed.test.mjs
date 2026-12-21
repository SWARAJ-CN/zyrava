import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

function load(file, dependencies = {}, fetch = globalThis.fetch) {
  const exports = {};
  const { outputText } = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  new Function("exports", "require", "fetch", outputText)(exports, name => dependencies[name], fetch);
  return exports;
}
const catalogues = load("lib/regional-catalogues.ts");
const relevance = load("lib/search-relevance.ts");
const discovery = load("lib/discovery-feed.ts");
const filters = load("components/features/music/filters.ts");
const mix = load("lib/feed-mix.ts");
function endpoint(searchSongs, fetch, chart = [], getMixHighlights = async () => ({ trending: [], releases: [] }), after = () => {}) {
  const trending = load("lib/trending-mix.ts", {
    "@/components/features/music/filters": filters, "./feed-mix": mix,
    "@/lib/saavn": { dedupeSongs: songs => songs, getMixHighlights, getPlaylistDetail: async () => ({ songs: chart }) },
  });
  const { GET } = load("app/api/music/regional/route.ts", {
    "next/server": { after },
    "@/lib/regional-catalogues": catalogues, "@/lib/search-relevance": relevance,
    "@/lib/discovery-feed": discovery, "@/lib/trending-mix": trending,
    "@/components/features/music/filters": filters, "@/lib/feed-mix": mix,
    "@/lib/saavn": { searchSongs, dedupeSongs: songs => songs },
  }, fetch);
  return query => GET(new Request("https://example.invalid/api/music/regional?" + query));
}
test("only the first regional page counts and the counter receives just the catalogue code", async () => {
  const pending = [], requests = [];
  const get = endpoint(async () => ({ songs: [], total: 0 }), async (url, options) => {
    if (options.method !== "POST") return new Response(null, { status: 404 });
    requests.push({ url, options });
    throw new Error("Analytics unavailable");
  }, [], undefined, task => pending.push(task));
  assert.equal((await get("country=IN&state=IN-KL&lat=10&user=id")).status, 200);
  assert.equal((await get("country=IN&state=IN-KL&page=2")).status, 200);
  assert.equal((await get("country=BR")).status, 200);
  assert.equal((await get("country=US&state=IN-KL")).status, 400);
  assert.equal(requests.length, 0);
  await Promise.all(pending.map(task => task()));
  assert.deepEqual(requests.map(({ options }) => JSON.parse(options.body)), [{ code: "IN-KL" }, { code: "BR" }]);
  for (const { url, options } of requests) {
    assert.equal(new URL(url).pathname, "/api/visits/regional-mix");
    assert.deepEqual(options.headers, { "Content-Type": "application/json" });
  }
});
test("coordinates resolve to state catalogues or country charts without a geocoder request", async () => {
  const { locateMusicArea } = load("lib/locate-music-area.ts", {
    "@rapideditor/country-coder": await import("@rapideditor/country-coder"),
    "./regional-catalogues": catalogues,
    "./india-music-regions.json": { default: JSON.parse(readFileSync("lib/india-music-regions.json", "utf8")) },
  });
  assert.deepEqual(await locateMusicArea(9.97, 76.27), { country: "IN", state: "IN-KL", name: "Kerala" });
  assert.equal((await locateMusicArea(13.08, 80.27)).state, "IN-TN");
  assert.equal((await locateMusicArea(48.85, 2.35)).country, "FR");
  assert.equal(await locateMusicArea(0, 0), null);
});
test("Kerala opens with current local trends, new releases and popular hits, even during a search outage", async () => {
  const track = (id, age, playCount, language = "malayalam") => ({
    id, title: id, artist: id, album: id, language, playCount,
    releaseDate: new Date(Date.now() - age * 86_400_000).toISOString().slice(0, 10),
    streamUrl: "https://cdn.example/" + id,
  });
  const trending = track("trending", 18, 500000);
  const single = track("single", 3, 20000);
  const hit = track("popular", 100, 10000000);
  const other = track("other", 1, 100000000, "hindi");
  const chart = [other, trending, hit, ...Array.from({length: 30}, (_, i) => track("old" + i, 900, 8000000))];
  const requested = [];
  const get = endpoint(async () => { throw Error("offline"); }, undefined, chart, async language => {
    requested.push(language);
    return { trending: [other, trending], releases: [other, single] };
  });
  const first = (await (await get("country=IN&state=IN-KL")).json()).songs;
  const next = (await (await get("country=IN&state=IN-KL&page=2")).json()).songs;
  assert.deepEqual(first.slice(0, 3).map(s => s.id), ["trending", "single", "popular"]);
  assert.ok([...first, ...next].every(s => s.language === "malayalam"));
  assert.equal(new Set([...first, ...next].map(s => s.id)).size, 20);
  assert.deepEqual(requested, ["malayalam"]);
});
test("a missing regional chart and highlights fall back to ranked local catalogue songs", async () => {
  const song = { id: "classic", title: "Classic", album: "", artist: "A", language: "Malayalam", streamUrl: "https://cdn.example/a" };
  const get = endpoint(async () => ({ total: 3, songs: [
    song, { ...song, id: "wrong", language: "Hindi", playCount: 99999999 },
    { ...song, id: "popular", title: "Popular", playCount: 500000 },
  ] }), undefined, [], async () => { throw Error("highlights unavailable"); });
  const data = await (await get("country=IN&state=IN-KL")).json();
  assert.deepEqual(data.songs.map(s => s.id), ["popular", "classic"]);
});
test("state feeds exclude other language tags even when returned by the catalogue", async () => {
  const song = (id, language) => ({ id, title: id, album: "", artist: "Artist", language, streamUrl: "https://cdn.example/track" });
  const catalogue = Array.from({ length: 25 }, (_, i) => song("song" + i, "Malayalam"));
  const get = endpoint(async (term, limit, page) => {
    assert.equal(term, "Malayalam songs"); assert.equal(page, 1); assert.equal(limit, 30);
    return { total: 27, songs: [song("other", "Hindi"), ...catalogue, song("untagged", "")] };
  }, undefined, [song("Chart leader", "Malayalam")]);
  const first = (await (await get("country=IN&state=IN-KL")).json()).songs;
  const second = (await (await get("country=IN&state=IN-KL&page=2")).json()).songs;
  assert.equal(first.length, 10); assert.equal(second.length, 10);
  assert.equal(first[0].title, "Chart leader");
  assert.ok([...first, ...second].every(s => s.language === "Malayalam"));
  assert.equal(new Set([...first, ...second].map(s => s.id)).size, 20);
  assert.equal((await get("country=US&state=IN-KL")).status, 400);
});
test("a country feed admits only matching chart recordings and rejects a redirected storefront", async () => {
  const song = { id: "one", streamUrl: "https://cdn.example/one", title: "One Track", artist: "One Artist", album: "", language: "French" };
  const feed = { id: { label: "https://itunes.apple.com/fr/rss/topsongs/limit=100/json" },
    entry: [{ "im:name": { label: song.title }, "im:artist": { label: song.artist } }] };
  const get = endpoint(async () => ({ songs: [{ ...song, artist: "Different Singer" }, song] }), async () => Response.json({ feed }));
  assert.deepEqual((await (await get("country=FR")).json()).songs, [song]);
  assert.deepEqual((await (await get("country=DE")).json()).songs, []);
});
