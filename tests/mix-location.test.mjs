import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import ts from "typescript";

const { outputText } = ts.transpileModule(readFileSync("components/features/music/useRegionalFeed.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const area = { country: "IN", state: "IN-KL", name: "Kerala" };
const position = { coords: { latitude: 9.97, longitude: 76.27 } };

// Hold each browser callback until the test chooses to grant, deny or cancel.
function openMix({ saved, permission, secure = true } = {}) {
  const requests = [];
  const storage = new Map([["zyrava:mix-mode", saved]]);
  const window = {
    isSecureContext: secure,
    sessionStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
  };
  const navigator = {
    permissions: { query: async () => ({ state: permission }) },
    geolocation: { getCurrentPosition: (resolve, reject) => requests.push({ resolve, reject }) },
  };
  const effects = [];
  const generation = { current: 0 };
  let state;
  const react = {
    useState: initial => [state ??= initial(), value => { state = value; }],
    useRef: () => generation, useCallback: fn => fn, useEffect: fn => effects.push(fn),
  };
  const imports = { react, "@/lib/locate-music-area": { locateMusicArea: async () => area } };
  const exports = {};
  new Function("exports", "require", "window", "navigator", outputText)(exports, name => imports[name], window, navigator);
  const render = () => exports.useRegionalFeed(true);
  render();
  for (const effect of effects) effect();
  return { render, requests, storage };
}

test("the first mix waits for an explicit choice and skipping never requests location", () => {
  const { render, requests, storage } = openMix();
  assert.ok(render().choosing && render().waiting);
  render().showWorldwide();
  assert.equal(render().waiting, false);
  assert.equal(render().area, null);
  assert.deepEqual([...storage.values()], ["worldwide"]);
  assert.equal(requests.length, 0);
  assert.equal(openMix({ saved: "worldwide" }).render().choosing, false);
  assert.equal(openMix({ secure: false }).render().waiting, false);
});

test("opting in selects the local feed and switching back stores only the mode", async () => {
  const { render, requests, storage } = openMix();
  render().toggle();
  assert.ok(render().waiting && render().locating);
  requests[0].resolve(position);
  await setImmediate();
  assert.deepEqual(render().area, area);
  assert.deepEqual([...storage.values()], ["regional"]);
  render().toggle();
  assert.equal(render().area, null);
  assert.deepEqual([...storage.values()], ["worldwide"]);
  assert.equal(requests.length, 1);
});

test("denial and a late result after cancellation both leave the worldwide mix selected", async () => {
  const { render, requests } = openMix();
  render().toggle();
  requests[0].reject({ code: 1 });
  await setImmediate();
  assert.match(render().notice, /worldwide mix/i);
  assert.equal(render().waiting, false);
  render().toggle();
  render().toggle();
  requests[1].resolve(position);
  await setImmediate();
  assert.equal(render().area, null);
  assert.equal(render().locating, false);
});

test("restoring a regional choice only reads location with an existing browser grant", async () => {
  for (const permission of ["prompt", "denied", "granted"]) {
    const { render, requests } = openMix({ saved: "regional", permission });
    await setImmediate();
    assert.equal(requests.length, permission === "granted" ? 1 : 0);
    requests[0]?.resolve(position);
    await setImmediate();
    assert.equal(render().waiting, false);
    assert.deepEqual(render().area, permission === "granted" ? area : null);
  }
});
