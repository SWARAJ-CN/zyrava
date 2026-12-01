import { iso1A2Code } from "@rapideditor/country-coder";
import { stateLanguages, type MusicArea } from "./regional-catalogues";

function insideRing(lon: number, lat: number, ring: number[][]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [x, y] = ring[i], [prevX, prevY] = ring[j];
    if ((y > lat) !== (prevY > lat) && lon < (prevX - x) * (lat - y) / (prevY - y) + x) inside = !inside;
  }
  return inside;
}

// On coastlines the country and state datasets can disagree by a few kilometres.
function nearestCoastalState<T extends { polygons: number[][][][] }>(states: T[], lon: number, lat: number) {
  const scale = Math.cos(lat * Math.PI / 180);
  let nearest: T | undefined;
  let best = (5 / 111) ** 2;
  for (const state of states) for (const [ring] of state.polygons) {
    for (let i = 1; i < ring.length; i++) {
      const [x, y] = ring[i - 1];
      const dx = (ring[i][0] - x) * scale, dy = ring[i][1] - y;
      const px = (lon - x) * scale, py = lat - y;
      const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy || 1)));
      const distance = (px - t * dx) ** 2 + (py - t * dy) ** 2;
      if (distance < best) { best = distance; nearest = state; }
    }
  }
  return nearest;
}

export async function locateMusicArea(lat: number, lon: number): Promise<MusicArea | null> {
  const country = iso1A2Code([lon, lat], { level: "territory" });
  if (!country) return null;
  if (country === "IN") {
    // Natural Earth 1:50m Admin 1 boundaries (public domain), rounded to 0.001°.
    const { default: states } = await import("./india-music-regions.json");
    const state = states.find(s => s.polygons.some(([outer, ...holes]) =>
      insideRing(lon, lat, outer) && !holes.some(hole => insideRing(lon, lat, hole))))
      ?? nearestCoastalState(states, lon, lat);
    if (state && stateLanguages[state.code]) return { country, state: state.code, name: state.name };
  }
  const name = new Intl.DisplayNames(["en"], { type: "region" }).of(country) || country;
  return { country, name };
}
