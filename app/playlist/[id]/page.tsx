import { cache } from "react";
import type { Metadata } from "next";
import { getSharedPlaylist } from "@/lib/shared-playlist-server";
import { playlistShareUrl } from "@/lib/playlist-share";
import { SharedPlaylistPage } from "@/components/features/music/SharedPlaylistPage";

const resolvePlaylist = cache(async (id: string) => {
  return getSharedPlaylist(id).catch(() => null);
});

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const playlist = await resolvePlaylist((await params).id);
  if (!playlist) return { title: "Shared playlist", robots: { index: false } };
  const { id, title, image } = playlist;
  const url = playlistShareUrl(id);
  const description = `Listen to ${title} on ZYRAVA.`;
  const images = image ? [{ url: image, alt: title }] : [];
  return {
    title, description, alternates: { canonical: url },
    ...(id.startsWith("shared-") && { robots: { index: false, follow: false } }),
    openGraph: { title, description, url, siteName: "ZYRAVA", type: "music.playlist", images },
    twitter: { card: "summary_large_image", title, description, images },
  };
}

export default async function PlaylistPage({ params }: Props) {
  return <SharedPlaylistPage playlist={await resolvePlaylist((await params).id)} />;
}
