import { MusicApiError, searchPlaylists } from "@/lib/saavn";

export const dynamic = "force-dynamic";

const DEFAULT_LIMIT = 24;
const MAX_LIMIT = 50;

/** Catalogue playlists for the home search. Cached briefly at the edge. */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const query = (searchParams.get("q") ?? "").trim();
  const page = Number(searchParams.get("page") ?? 1);
  const limit = Number(searchParams.get("limit") ?? DEFAULT_LIMIT);
  if (!Number.isSafeInteger(page) || page < 1 || !Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    return Response.json({ error: "Invalid playlist page or page size." }, { status: 400 });
  }
  if (!query && searchParams.get("mode") !== "featured") {
    return Response.json({ error: "Enter a playlist search." }, { status: 400 });
  }

  try {
    const result = await searchPlaylists(query, limit, page);
    if (!result) {
      return Response.json(
        { error: "Playlists are unavailable right now." },
        { status: 502 }
      );
    }
    return Response.json(result, {
      headers: {
        "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
      },
    });
  } catch (error) {
    if (error instanceof MusicApiError) {
      return Response.json({ error: "Playlists are unavailable right now." }, { status: error.status === 429 ? 429 : 502 });
    }
    return Response.json({ error: "Playlists are unavailable right now." }, { status: 502 });
  }
}
