import { discoverItems, discoverTracks, MusicApiError } from "@/lib/saavn";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const section = params.get("section");
  if (section !== "artists" && section !== "podcasts" && section !== "radio") {
    return Response.json({ error: "Choose Podcasts, Top Artists, or Radio." }, { status: 400 });
  }
  const id = params.get("id");
  const season = params.get("season") ?? "1";
  const language = params.get("language") ?? "hindi";
  if (id !== null && (!id.trim() || id.length > 150 || !/^\d{1,4}$/.test(season) || !/^[a-z]{1,30}$/i.test(language))) {
    return Response.json({ error: "Invalid catalogue selection." }, { status: 400 });
  }

  try {
    const data = id === null ? { items: await discoverItems(section) } : { songs: await discoverTracks(section, id, season, language) };
    return Response.json(data, { headers: { "Cache-Control": id === null ? "public, s-maxage=600, stale-while-revalidate=300" : "no-store" } });
  } catch (cause) {
    const error = cause instanceof MusicApiError ? cause : new MusicApiError("Could not load the catalogue.", 502);
    return Response.json({ error: "Couldn’t load music. Please try again." }, { status: error.status === 429 ? 429 : 502 });
  }
}
