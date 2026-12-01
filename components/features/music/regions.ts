/** Language catalogues, starting with a shuffled multilingual home feed. */
export interface Region {
  /** Display name, also the queue label used by the player. */
  label: string;
  nativeName?: string;
  /** Catalogue queries for this region (one is typically enough). */
  queries: string[];
  /** One-line mood description shown under the name. */
  hint: string;
  /** Fallback cover gradient while artwork loads. */
  tone: string;
}

const languages: Region[] = [
  {
    label: "Malayalam",
    queries: ["malayalam songs"],
    hint: "Kerala melodies",
    tone: "var(--chart-3)",
  },
  {
    label: "Tamil",
    queries: ["tamil songs"],
    hint: "Kollywood beats",
    tone: "var(--chart-4)",
  },
  {
    label: "Hindi",
    queries: ["hindi songs"],
    hint: "Bollywood & classics",
    tone: "var(--chart-2)",
  },
  {
    label: "Telugu",
    queries: ["telugu songs"],
    hint: "Tollywood hits",
    tone: "var(--chart-1)",
  },
  {
    label: "Punjabi",
    queries: ["punjabi songs"],
    hint: "Bhangra energy",
    tone: "var(--chart-5)",
  },
  {
    label: "English",
    queries: ["top english hits"],
    hint: "Global pop & rock",
    tone: "var(--chart-6)",
  },
  {
    label: "Kannada",
    queries: ["kannada songs"],
    hint: "Sandalwood tunes",
    tone: "var(--chart-7)",
  },
  {
    label: "Bengali",
    queries: ["bengali songs"],
    hint: "adda & melody",
    tone: "var(--chart-2)",
  },
  {
    label: "Marathi",
    queries: ["marathi songs"],
    hint: "pavni & mass",
    tone: "var(--chart-3)",
  },
  {
    label: "Gujarati",
    queries: ["gujarati songs"],
    hint: "garba beats",
    tone: "var(--chart-4)",
  },
  {
    label: "Bhojpuri",
    queries: ["bhojpuri songs"],
    hint: "high-voltage folk",
    tone: "var(--chart-8)",
  },
  {
    label: "Nepali",
    queries: ["nepali songs"],
    hint: "Himalayan folk",
    tone: "var(--chart-1)",
  },
  {
    label: "Arabic",
    queries: ["arabic songs"],
    hint: "oud & desert pop",
    tone: "var(--chart-5)",
  },
  {
    label: "K-pop",
    nativeName: "Korean 한국어",
    queries: ["korean pop songs"],
    hint: "Seoul stages",
    tone: "var(--chart-6)",
  },
  ...[
    "Spanish", "French", "Japanese", "Portuguese", "German", "Italian",
    "Indonesian", "Turkish", "Persian", "Urdu", "Odia", "Assamese",
    "Sanskrit", "Rajasthani",
  ].map((label, index) => ({
    label,
    queries: [`${label.toLowerCase()} songs`],
    hint: `Discover ${label} music`,
    tone: `var(--chart-${index % 8 + 1})`,
  })),
  ...[
    ["Albanian", "Shqip", "albanian pop"],
    ["Azerbaijani", "Azərbaycanca", "azerbaijani pop"],
    ["Bulgarian", "Български", "bulgarian pop"],
    ["Chinese", "中文", "mandopop"],
    ["Croatian", "Hrvatski", "croatian pop"],
    ["Danish", "Dansk", "dansk pop"],
    ["Finnish", "Suomi", "suomipop"],
    ["Greek", "Ελληνικά", "greek laika"],
    ["Hausa", "Hausa", "hausa music"],
    ["Hebrew", "עברית", "עומר אדם"],
    ["Kazakh", "Қазақша", "kazakh pop"],
    ["Malay", "Bahasa Melayu", "lagu melayu"],
    ["Polish", "Polski", "polski pop"],
    ["Serbian", "Српски", "serbian pop"],
    ["Slovak", "Slovenčina", "slovak pop"],
    ["Yoruba", "Yorùbá", "yoruba gospel"],
    ["Zulu", "IsiZulu", "zulu gospel"],
    ["Afrikaans", "Afrikaans", "afrikaanse musiek"],
    ["Amharic", "አማርኛ", "amharic songs"],
    ["Czech", "Čeština", "czech pop"],
    ["Dutch", "Nederlands", "nederlandstalige hits"],
    ["Haryanvi", "हरियाणवी", "haryanvi songs"],
    ["Hungarian", "Magyar", "magyar slágerek"],
    ["Norwegian", "Norsk", "norsk pop"],
    ["Romanian", "Română", "muzică românească"],
    ["Russian", "Русский", "русская поп музыка"],
    ["Swahili", "Kiswahili", "nyimbo za kiswahili"],
    ["Swedish", "Svenska", "svenska hits"],
    ["Tagalog", "Tagalog", "opm tagalog"],
    ["Thai", "ไทย", "thai pop"],
    ["Ukrainian", "Українська", "українські пісні"],
    ["Vietnamese", "Tiếng Việt", "nhạc trẻ"],
  ].map(([label, nativeName, query], index) => ({
    label, nativeName, queries: [query],
    hint: `Discover ${label} music`,
    tone: `var(--chart-${index % 8 + 1})`,
  })),
];

export const REGIONS: Region[] = [
  {
    label: "Mix",
    queries: languages.flatMap(language => language.queries),
    hint: "",
    tone: "var(--chart-1)",
  },
  ...languages,
];

/** Include newly published languages and language tags on tracks returned by search. */
export function addCatalogueLanguages(regions: Region[], names: unknown[]): Region[] {
  const known = new Set(regions.map(region => region.label.toLowerCase()));
  for (const alias of ["korean", "unknown", "undefined", "instrumental", "various", "other"]) known.add(alias);
  const additions: Region[] = [];
  for (const name of names) {
    if (typeof name !== "string") continue;
    const key = name.trim().toLowerCase();
    if (!/^[\p{L}][\p{L}\p{M} '-]{0,63}$/u.test(key) || known.has(key)) continue;
    known.add(key);
    const label = key.replace(/(^|[ -])(\p{L})/gu, (_, prefix, letter: string) => prefix + letter.toUpperCase());
    additions.push({ label, hint: `Discover ${label} music`, queries: [`${key} songs`],
      tone: `var(--chart-${(regions.length + additions.length) % 8 + 1})` });
  }
  if (!additions.length) return regions;
  const mix = { ...regions[0], queries: [...regions[0].queries, ...additions.flatMap(region => region.queries)] };
  return [mix, ...regions.slice(1), ...additions];
}
