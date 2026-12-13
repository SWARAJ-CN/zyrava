import { songFingerprint, type Song } from "./saavn";

export interface FeedPage {
  batch: number;
  offset: number;
  songs: Song[];
  pageCount: number;
  total?: number;
}

type SourcePage = { songs: Song[]; remainingPages: number };

// A narrow filter must not scan the entire catalogue in one request.
const MAX_BATCHES_PER_PAGE = 4;

/** One cursor per feed. Source pages can lose rows to filters, duplicate
 * recordings and missing streams, so they don't line up with visible pages. */
export function createFeedPager(pageSize: number) {
  const pages: { offset: number; songs: Song[] }[] = [];
  const pending: Song[] = [];
  const ids = new Set<string>();
  const recordings = new Set<string>();
  let source = 0;
  let remainingPages = 1;
  let shown = 0;

  return async function getPage(
    requested: number,
    read: (source: number) => Promise<SourcePage>,
    signal: AbortSignal,
  ): Promise<FeedPage> {
    // A numbered jump must use the same boundaries as clicking Next.
    while (pages.length <= requested && (remainingPages || pending.length)) {
      for (let i = 0; i < MAX_BATCHES_PER_PAGE && pending.length < pageSize && remainingPages; i++) {
        signal.throwIfAborted();
        let result: SourcePage;
        try {
          result = await read(source);
        } catch (error) {
          // Keep usable rows on a failed top-up. Next retries this source.
          if (signal.aborted || !pending.length) throw error;
          break;
        }
        signal.throwIfAborted();
        source++;
        remainingPages = result.remainingPages;
        for (const song of result.songs) {
          const key = songFingerprint(song);
          if (ids.has(song.id) || recordings.has(key)) continue;
          ids.add(song.id);
          recordings.add(key);
          pending.push(song);
        }
      }
      if (!pending.length && !remainingPages && pages.length) break;
      const songs = pending.splice(0, pageSize);
      pages.push({ songs, offset: shown });
      shown += songs.length;
    }
    const batch = Math.min(requested, pages.length - 1);
    return {
      ...pages[batch],
      batch,
      pageCount: pages.length + Math.ceil(pending.length / pageSize) + remainingPages,
      // The catalogue total counts raw rows. Only advertise a verified total.
      total: remainingPages ? undefined : shown + pending.length,
    };
  };
}
