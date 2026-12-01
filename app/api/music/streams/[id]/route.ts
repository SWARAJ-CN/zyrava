import { getSongDetail } from "@/lib/saavn";

/** Refresh signed media links by recording ID. Search results can refer to a different master. */
export async function GET(_request: Request, { params }: RouteContext<"/api/music/streams/[id]">) {
  const { id } = await params;
  const song = await getSongDetail(id);
  const headers = { "Cache-Control": "no-store" };
  if (!song) return Response.json({ error: "Recording unavailable" }, { status: 404, headers });
  return Response.json({ urls: [song.streamUrl, ...(song.streamAlternates ?? [])] }, { headers });
}
