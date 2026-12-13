import type { Song } from "@/lib/saavn";

export interface Vibe {
  /** Value used in state / keys. */
  value: string;
  /** Chip label. */
  label: string;
  /** Search angles — several words sets per vibe, tried in order. */
  queries: string[];
  /** Words that qualify a song's title / artist / album for this vibe. */
  match: string[];
}

export const VIBES: Vibe[] = [
  {
    value: "party",
    label: "Party",
    queries: ["party songs", "dance hits", "remix dance"],
    match: ["party", "dance", "dj", "remix", "celebr", "gala", "thillana"],
  },
  {
    value: "travel",
    label: "Bus & travel",
    queries: ["bus travel songs", "journey road songs", "yatra payanam"],
    match: [
      "bus", "train", "travel", "journey", "auto", "rail", "ride", "highway",
      "road", "yatra", "prayanam", "payanam", "sapadham", "kathal",
    ],
  },
  {
    value: "background",
    label: "Background",
    queries: ["instrumental bgm", "background theme songs", "lofi ambient"],
    match: ["bgm", "instrumental", "theme", "background", "ambience", "score"],
  },
  {
    value: "sleep",
    label: "Sleep",
    queries: ["sleep songs", "lofi sleep night", "calm lullaby"],
    match: ["sleep", "lofi", "chill", "calm", "relax", "lullaby", "night", "thookam", "moon"],
  },
  {
    value: "devotional",
    label: "Devotional",
    queries: ["devotional songs", "devotional bhajan", "bhakti songs"],
    match: [
      "bhajan", "aarti", "mantra", "devi", "krishna", "rama", "shiva", "ganesh",
      "temple", "sloka", "devotional", "bakthi", "bhakti", "bhakthi", "suprabhatham",
      "ayyappa", "sabarimala", "guruvayur", "saranam", "sharanam", "stotram", "stothram",
      "prayer", "worship", "hymn", "gospel", "jesus", "yeshu", "allah", "nasheed",
      "ഭക്തി", "അയ്യപ്പ", "ഗുരുവായൂർ", "കൃഷ്ണ", "പ്രാർത്ഥന", "യേശു", "ശരണം",
    ],
  },
  {
    value: "romantic",
    label: "Romantic",
    queries: ["romantic love songs", "love melody songs", "duet love"],
    match: ["love", "romantic", "pyaar", "kadhal", "heart", "ishq", "sneham", "madanam"],
  },
  {
    value: "workout",
    label: "Workout",
    queries: ["workout gym songs", "high energy songs", "beast mode"],
    match: ["workout", "gym", "run", "energy", "power", "beast", "pump", "sprint"],
  },
  {
    value: "sad",
    label: "Sad",
    queries: ["sad songs", "alone songs", "breakup songs"],
    match: ["sad", "alone", "breakup", "pain", "lonely", "tear", "viraham", "dard"],
  },
  {
    value: "folk",
    label: "Folk",
    queries: ["naadan paattu", "folk songs", "village songs"],
    match: ["folk", "nadan", "naattu", "gramath", "village", "tribal", "desath"],
  },
  {
    value: "classical",
    label: "Classical",
    queries: ["classical songs", "carnatic instrumental", "raga fusion"],
    match: ["raga", "carnatic", "hindustani", "sitar", "veena", "classical", "tuppan"],
  },
  {
    value: "focus",
    label: "Focus",
    queries: ["study focus music", "lofi beats study", "instrumental work"],
    match: ["study", "focus", "lofi", "concentration", "calm", "piano", "ambient"],
  },
  {
    value: "monsoon",
    label: "Monsoon",
    queries: ["rain songs", "monsoon melodies", "barish"],
    match: ["rain", "barsa", "barish", "monsoon", "neer", "megha", "thudum"],
  },
  {
    value: "celebration",
    label: "Celebration",
    queries: ["wedding songs", "celebration hits", "festive songs"],
    match: ["wedding", "celebr", "fest", "marriage", "kalyanam", "mandap", "naadu"],
  },
  {
    value: "retro",
    label: "Retro",
    queries: ["old classic hits", "retro songs", "70s 80s melodies"],
    match: ["retro", "classic", "old", "vintage", "70s", "80s", "golden"],
  },
  {
    value: "acoustic",
    label: "Acoustic",
    queries: ["unplugged songs", "acoustic covers", "guitar version"],
    match: ["acoustic", "unplugged", "guitar", "cover", "stripped", "lullaby"],
  },
  {
    value: "energy",
    label: "High energy",
    queries: ["mass energy songs", "anthem beats", "gym hype songs"],
    match: ["mass", "anthem", "energy", "power", "hype", "fight", "kand"],
  },
];

const languageAliases = new Map([
  ["ml", "malayalam"], ["mal", "malayalam"], ["മലയാളം", "malayalam"],
  ["k-pop", "korean"], ["oriya", "odia"],
]);

export function languageKey(label: string): string {
  const key = label.normalize("NFKC").trim().toLowerCase();
  return languageAliases.get(key) ?? key;
}

/** Spend the query budget on different languages before trying a second phrase. */
export function vibeQueries(vibe: Vibe, labels: string[], batch: number): string[] {
  if (labels.includes("Mix")) return vibe.queries;
  const languages = [...new Set(labels.map(languageKey))];
  const limit = 6;
  const start = languages.length > limit ? (batch * limit) % languages.length : 0;
  const queries: string[] = [];
  for (const phrase of vibe.queries.slice(0, 2)) {
    for (let i = 0; i < languages.length; i++) {
      const language = languages[(start + i) % languages.length];
      queries.push(`${language} ${phrase}`);
      if (queries.length === limit) return queries;
    }
  }
  return queries;
}

export function matchesVibe(song: Song, vibe: Vibe): boolean {
  // A singer's name (e.g. Krishna) is not evidence that a track is devotional.
  if (vibe.value === "devotional") {
    const words = `${song.title} ${song.album}`.normalize("NFKC").toLowerCase().split(/[^\p{L}\p{M}]+/u);
    return words.some(word => vibe.match.some(keyword => word.startsWith(keyword)));
  }
  const text = `${song.title} ${song.artist} ${song.album}`.toLowerCase();
  return vibe.match.some((keyword) => text.includes(keyword));
}
