import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";

function load(path, imports = {}) {
  const source = ts.transpileModule(fs.readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  new Function("exports", "require", source)(exports, key => imports[key]);
  return exports;
}
const offline = load("lib/offline.ts");
const probes = [];
const music = load("lib/music-folder.ts", {
  "./offline": { ...offline, readDuration: async file => { probes.push(file.name); return 90; } },
});
const song = { id: "a1", artist: "Avi", title: "Ocean", duration: 123,
  streamUrl: "https://audio.test/song_320.mp4?token=test", streamAlternates: ["https://audio.test/song_96.mp4"] };

function file(name, text = "audio", modified = 500) {
  return { name, kind: "file", getFile: async () => new File([text], name, { type: "audio/mpeg", lastModified: modified }) };
}
function directory(name, entries) {
  return { name, kind: "directory", async *values() { yield* entries; } };
}

test("only offers available audio tiers and preserves the downloaded encoding", () => {
  assert.deepEqual(music.audioChoices(song).map(x => x.label), ["320 kbps · M4A", "96 kbps · M4A"]);
  assert.equal(music.audioExtension(song.streamUrl, "audio/mpeg"), "mp3");
  assert.equal(music.audioExtension("track.flac?sig=a", "application/octet-stream"), "flac");
  assert.equal(music.downloadName(song), "Avi - Ocean");
  assert.equal(music.downloadName(song, "Rock/Pop?*.mp3"), "RockPop");
  assert.ok(Buffer.byteLength(music.downloadName(song, "🎧".repeat(150))) <= 220);
});

test("a repeated name gets a separate file and never opens the existing one for writing", async () => {
  const writes = [];
  const picked = {
    async getFileHandle(name, opts) {
      if (name === "Ocean.mp3") return file(name);
      if (!opts?.create) throw new DOMException("missing", "NotFoundError");
      return { ...file(name, ""), createWritable: async () => ({
        write: async data => writes.push([name, await data.text()]), close: async () => writes.push("closed"),
      }) };
    },
  };
  await music.writeSong(picked, "Ocean", "mp3", new Blob(["new song"]));
  assert.deepEqual(writes, [["Ocean (2).mp3", "new song"], "closed"]);
  const denied = { getFileHandle: async () => { throw new DOMException("denied", "NotAllowedError"); } };
  await assert.rejects(music.writeSong(denied, "Ocean", "mp3", new Blob()), { name: "NotAllowedError" });
});

test("scanning a folder keeps catalogue metadata, resolves nested duplicates and detects external changes", async () => {
  const download = file("renamed.mp3");
  const local = file("Band - Dawn.mp3");
  const broken = { ...file("missing.mp3"), getFile: async () => { throw Error("not found"); } };
  const root = directory("Music", [download, local, broken, file("note.txt"), file("empty.mp3", ""),
    directory("Live", [local])]);
  const downloaded = music.downloadedTrack(song, await download.getFile());
  const scan = tracks => music.scanMusicFolder({ handle: root, tracks }, new AbortController().signal);
  const first = await scan([downloaded]);
  assert.equal(first.skipped, 1);
  assert.equal(first.files.size, 3);
  assert.equal(first.files.get(song.id), download);
  assert.equal(first.tracks[0].title, "Ocean");
  assert.equal(first.tracks[0].duration, 123);
  assert.equal(first.tracks.filter(track => track.artist === "Band").length, 2);
  assert.equal(probes.length, 2);
  const same = await scan(first.tracks);
  assert.equal(probes.length, 2);
  assert.deepEqual(same.tracks, first.tracks);
  root.values = directory("Music", [file("renamed.mp3", "changed", 501)]).values;
  const changed = await scan(same.tracks);
  assert.equal(changed.files.has(song.id), false);
  assert.equal(changed.tracks.length, 1);
  assert.equal(changed.tracks[0].title, "renamed");
  assert.equal(offline.toSong(changed.tracks[0]).streamUrl, "");
  assert.equal(offline.toSong(changed.tracks[0]).offline.kind, "local");
});

test("disconnect cancels a stale scan and older browser copies survive a folder change", async () => {
  const handle = directory("Music", [file("My song.mp3")]);
  const signal = AbortSignal.abort();
  await assert.rejects(music.scanMusicFolder({ handle, tracks: [] }, signal), { name: "AbortError" });
  const track = music.downloadedTrack(song, await file("My song.mp3").getFile());
  const older = { ...track, id: "old", kind: "local" };
  const another = { ...track, id: "other", fileName: "Other.mp3" };
  assert.deepEqual(music.mergeDownloads([track], [older, another]), [track, another]);
  assert.deepEqual(music.mergeDownloads([], [older]), [older]);
});
