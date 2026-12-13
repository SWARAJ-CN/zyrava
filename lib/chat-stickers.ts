export type ChatSticker = {
  id: string;
  label: string;
  creator: string;
  image: string;
  audio?: string;
  source: string;
};

// Keep labels and source URLs stable. Older messages use this exact pair.
const soundStickers = [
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

// Curated, locally hosted packs. Attribution lives in /stickers/credits.txt.
const characters = [
  ["funny-everyday-variant-drama-cat-dj", "DJ cat"],
  ["funny-drama-cat-judgment", "Judging cat"],
  ["funny-little-bear-floor-laugh", "Laughing bear"],
  ["funny-tiny-frog-polite-wave", "Frog waving hello"],
  ["little-bear-puppy-tail-wag", "Happy puppy"],
  ["funny-awkward-penguin-wave-back", "Penguin waving back"],
  ["little-bear-music-puppy-guitar", "Guitar puppy"],
  ["little-bear-heart-hug", "Heart hug"],
  ["funny-drama-cat-keyboard-flop", "Cat on the keyboard"],
  ["funny-little-bear-spit-take", "Spit take bear"],
  ["funny-tiny-frog-screaming", "Screaming frog"],
  ["little-bear-corgi-sploot", "Corgi nap"],
  ["funny-bear-listen-music", "Bear listening to music"],
  ["funny-awkward-penguin-slip", "Slipping penguin"],
  ["little-bear-blowing-kiss", "Blowing a kiss"],
  ["funny-drama-cat-empty-bowl", "Hungry cat"],
  ["funny-little-bear-tiny-violin", "Tiny violin bear"],
  ["funny-tiny-frog-unbothered", "Relaxed frog"],
  ["funny-everyday-variant-awkward-penguin-drums", "Drummer penguin"],
  ["little-bear-puppy-fetch", "Fetch puppy"],
  ["funny-awkward-penguin-small-talk", "Small talk penguin"],
  ["little-bear-cheeky-wink", "Cheeky wink"],
  ["funny-drama-cat-popcorn", "Popcorn cat"],
  ["funny-little-bear-no-thoughts", "No thoughts bear"],
  ["funny-everyday-variant-tiny-frog-singing", "Singing frog"],
  ["funny-tiny-frog-tiny-rage", "Angry frog"],
  ["little-bear-puppy-head-tilt", "Curious puppy"],
  ["funny-awkward-penguin-late", "Late penguin"],
  ["little-bear-shy-crush", "Shy crush"],
  ["funny-drama-cat-trophy", "Trophy cat"],
  ["funny-everyday-variant-drama-cat-piano", "Pianist cat"],
  ["funny-little-bear-confetti-oops", "Confetti bear"],
  ["funny-tiny-frog-heart-offer", "Frog with a heart"],
  ["little-bear-puppy-treat", "Puppy treat"],
  ["funny-awkward-penguin-invisible", "Invisible penguin"],
  ["little-bear-love-letter", "Love letter bear"],
  ["little-bear-variant-puppy-singing", "Singing puppy"],
  ["funny-drama-cat-box-fail", "Cat in a box"],
  ["funny-little-bear-sneaky-snack", "Snack time bear"],
  ["funny-tiny-frog-rain-dance", "Rain dance frog"],
  ["little-bear-puppy-kisses", "Puppy kisses"],
  ["funny-awkward-penguin-compliment", "Blushing penguin"],
  ["funny-everyday-variant-awkward-penguin-listening", "Penguin listening to music"],
  ["little-bear-care-package", "Care package"],
  ["funny-drama-cat-pretend-fine", "I am fine cat"],
  ["funny-little-bear-panic-papers", "Panic bear"],
  ["funny-tiny-frog-big-question", "Confused frog"],
  ["little-bear-puppy-bath", "Puppy bath"],
  ["funny-everyday-variant-tiny-frog-guitar", "Guitar frog"],
  ["funny-awkward-penguin-social-battery", "Social battery penguin"],
  ["little-bear-warm-scarf", "Warm scarf"],
  ["funny-drama-cat-applause", "Applause cat"],
  ["funny-little-bear-big-thumbs-up", "Thumbs up bear"],
  ["funny-tiny-frog-mushroom-nap", "Sleepy frog"],
  ["funny-bear-variant-funny-bear-dj", "DJ bear"],
  ["little-bear-puppy-blanket", "Cozy puppy"],
  ["funny-awkward-penguin-double-text", "Double texting penguin"],
  ["little-bear-reassuring-pat", "Reassuring pat"],
  ["funny-drama-cat-bath-refusal", "No bath cat"],
  ["funny-little-bear-blanket-burrito", "Blanket bear"],
  ["funny-everyday-variant-drama-cat-drums", "Drummer cat"],
  ["funny-tiny-frog-support", "Supportive frog"],
  ["little-bear-puppy-zoomies", "Puppy zoomies"],
  ["funny-awkward-penguin-dance", "Dancing penguin"],
  ["little-bear-tiny-friend", "Tiny friend"],
  ["funny-drama-cat-airplane-ears", "Airplane ears cat"],
  ["funny-everyday-variant-tiny-frog-piano", "Pianist frog"],
  ["funny-little-bear-dramatic-exit", "Dramatic exit bear"],
  ["funny-tiny-frog-jump-fail", "Jumping frog"],
  ["little-bear-puppy-nose-boop", "Puppy nose boop"],
  ["funny-awkward-penguin-thumbs", "Thumbs up penguin"],
  ["little-bear-heart-confetti", "Heart confetti"],
].map(([id, label]) => ({
  id: `mssgs-${id}`, label, creator: "mssgs-stickers.com",
  image: `/stickers/mssgs/${id}.webp`,
  source: `https://mssgs-stickers.com/stickers/${id}`,
}));

const fluent = [
  ["headphone", "Headphone"],
  ["guitar", "Guitar"],
  ["microphone", "Microphone"],
  ["musical_notes", "Musical notes"],
  ["drum", "Drum"],
  ["musical_keyboard", "Musical keyboard"],
  ["saxophone", "Saxophone"],
  ["violin", "Violin"],
  ["musical_score", "Musical score"],
  ["radio", "Radio"],
  ["studio_microphone", "Studio microphone"],
  ["mirror_ball", "Mirror ball"],
  ["wrapped_gift", "Wrapped gift"],
  ["rose", "Rose"],
  ["teddy_bear", "Teddy bear"],
  ["love_letter", "Love letter"],
  ["heart_with_ribbon", "Heart with ribbon"],
  ["rainbow", "Rainbow"],
  ["birthday_cake", "Birthday cake"],
  ["crown", "Crown"],
  ["sunflower", "Sunflower"],
  ["unicorn", "Unicorn"],
  ["butterfly", "Butterfly"],
  ["party_popper", "Party popper"],
].map(([id, label]) => ({
  id: `fluent-${id}`, label, creator: "Microsoft",
  image: `/stickers/fluent/${id}.png`,
  source: `https://raw.githubusercontent.com/microsoft/fluentui-emoji/main/assets/${encodeURIComponent(label)}/3D/${id}_3d.png`,
}));

const animated = [
  ["1f525", "Fire"],
  ["1f497", "Growing heart"],
  ["1f389", "Celebration"],
  ["1f64c", "Hooray"],
  ["1f44f", "Clapping"],
  ["1f44d", "Like"],
  ["1f47b", "Ghost"],
  ["1f648", "Shy monkey"],
].map(([id, label]) => ({
  id: `noto-${id}`, label, creator: "Google",
  image: `/stickers/noto/${id}.webp`,
  source: `https://fonts.gstatic.com/s/e/notoemoji/latest/${id}/512.webp`,
}));

// Spread each pack through the grid so the first page offers every style.
export const CHAT_STICKERS: ChatSticker[] = [characters, animated, fluent, soundStickers]
  .flatMap(pack => pack.map((sticker, index) => ({ sticker, position: index / pack.length })))
  .sort((a, b) => a.position - b.position)
  .map(entry => entry.sticker);

// Older clients can still open the original link.
export function stickerText(sticker: ChatSticker) {
  return `${sticker.label} sticker\n${sticker.source}`;
}

// Only an exact catalogue message is a sticker. A pasted link or a caption
// mentioning one should still appear as ordinary text.
const byMessage = new Map(CHAT_STICKERS.map(sticker => [stickerText(sticker), sticker]));

export function stickerFromText(text: string) {
  return byMessage.get(text);
}

export function chatPreviewText(text: string, mine = false) {
  if (stickerFromText(text)) return "Sticker";
  return mine ? `You: ${text}` : text;
}
