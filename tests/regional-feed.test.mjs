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
function endpoint(searchSongs, fetch, chart = []) {
  const { GET } = load("app/api/music/regional/route.ts", {
    "@/lib/regional-catalogues": catalogues, "@/lib/search-relevance": relevance,
    "@/lib/discovery-feed": discovery, "@/lib/trending-mix": { getLanguageChart: async () => chart },
    "@/lib/saavn": { searchSongs, dedupeSongs: songs => songs },
  }, fetch);
  return query => GET(new Request("https://example.invalid/api/music/regional?" + query));
}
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
