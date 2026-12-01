/** Public gallery items from https://ttstickers.pro/en/stickers-con-sonido.
 * The canonical link is the message payload, so older clients can open it too. */
export const CHAT_STICKERS = [
  { id: "F0ABBEE2CA301897", format: "ogg", label: "Curious kitten", creator: "Yanistikers" },
  { id: "A889280C4FB0AA43", format: "ogg", label: "Santa cat", creator: "MarvinCosmo" },
  { id: "38CAA9228825E426", format: "ogg", label: "Dance break", creator: "0.Zero" },
  { id: "633A7B93", format: "m4a", label: "Holiday guitar", creator: "Creador 050E9F" },
  { id: "0D8F560F", format: "ogg", label: "Christmas cartoon", creator: "Creador 050E9F" },
  { id: "72C4AA12", format: "m4a", label: "Tomorrow", creator: "Creador BB1989" },
  { id: "20B9447F", format: "m4a", label: "Sunbeam", creator: "Creador C0D4B4" },
  { id: "19682CA3", format: "m4a", label: "Night concert", creator: "Creador 392C7D" },
  { id: "496C83D4", format: "m4a", label: "Talking cats", creator: "Creador 1F2265" },
  { id: "3A18FC9A", format: "m4a", label: "Really?", creator: "Creador CE1C9C" },
  { id: "2EEEA38B", format: "m4a", label: "Cartoon close-up", creator: "Creador 47511C" },
  { id: "2CE90E38", format: "m4a", label: "Side glance", creator: "Gggjijgg" },
  { id: "6A542746", format: "m4a", label: "Hallway surprise", creator: "Creador 3F5BBC" },
  { id: "6A7B57F4", format: "m4a", label: "Late-night caption", creator: "Hamoooo" },
  { id: "60005C2E", format: "m4a", label: "Spanish lesson", creator: "Creador A77E04" },
  { id: "9FE6CA20", format: "m4a", label: "Double take", creator: "Gggjijgg" },
  { id: "18A5285994158FC1", format: "m4a", label: "At the checkout", creator: "SaidTQ" },
  { id: "E15948E3", format: "m4a", label: "Stay strong", creator: "vvantaeyy" },
  { id: "07E8FFC8", format: "ogg", label: "Photo reaction", creator: "Creador 60CF28" },
  { id: "E0F7BBDB3612EC92", format: "m4a", label: "Raise an eyebrow", creator: "Hfhyg_err" },
  { id: "06C67278322932DA", format: "ogg", label: "Dance game", creator: "MochiLuna21" },
].map(sticker => ({
  ...sticker,
  audio: `/stickers/ttstickers/${sticker.id}.${sticker.format}`,
  image: `/stickers/ttstickers/${sticker.id}.webp`,
  source: `https://ttstickers.pro/en/stickers/${sticker.id}`,
}));

export type ChatSticker = typeof CHAT_STICKERS[number];
export function stickerText(sticker: ChatSticker) {
  return `${sticker.label} sticker\n${sticker.source}`;
}
export function stickerFromText(text: string) {
  return CHAT_STICKERS.find(sticker => stickerText(sticker) === text);
}
