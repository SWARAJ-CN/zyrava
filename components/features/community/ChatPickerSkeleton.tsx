import { Skeleton } from "@/components/ui/Feedback";

export const stickerGrid = "grid grid-cols-[repeat(auto-fill,minmax(4rem,1fr))] auto-rows-[4.5rem] gap-1";
export const stickerHeight = "h-[9.25rem] max-h-[max(4.5rem,calc(80dvh-14rem))]";
export const emojiHeight = "h-[8.75rem] max-h-[max(2.75rem,calc(80dvh-10rem))]";

export function ChatPickerSkeleton({ stickers = false }: { stickers?: boolean }) {
  return (
    <div role="status" className="motion-reduce:[&_.skeleton]:animate-none motion-reduce:[&_.skeleton::after]:animate-none">
      <span className="sr-only">{stickers ? "Loading stickers" : "Loading emoji"}</span>
      {stickers && <div className="mb-2 flex gap-2" aria-hidden>
        <Skeleton className="h-9 flex-1 rounded-xl" />
        <Skeleton className="h-9 w-36 rounded-xl" />
      </div>}
      <div aria-hidden className={`overflow-hidden ${stickers ? stickerHeight + " " + stickerGrid : emojiHeight + " flex flex-wrap gap-1"}`}>
        {Array.from({ length: stickers ? 40 : 84 }, (_, index) =>
          <div key={index} className={stickers ? "grid place-items-center" : "grid size-11 place-items-center"}>
            <Skeleton className={stickers ? "size-14 rounded-2xl" : "size-7 rounded-full"} />
          </div>
        )}
      </div>
      {stickers && <Skeleton aria-hidden className="mx-auto mt-2 h-4 w-40" />}
    </div>
  );
}
