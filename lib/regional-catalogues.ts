/** Catalogue language tags for state-level discovery. Other areas use their country chart. */
export const stateLanguages: Record<string, string[]> = {
  "IN-KL": ["Malayalam"], "IN-LD": ["Malayalam"], "IN-TN": ["Tamil"],
  "IN-AP": ["Telugu"], "IN-TG": ["Telugu", "Urdu"], "IN-KA": ["Kannada"],
  "IN-MH": ["Marathi"], "IN-GJ": ["Gujarati"], "IN-PB": ["Punjabi"],
  "IN-CH": ["Punjabi", "Hindi"], "IN-HR": ["Haryanvi", "Hindi"],
  "IN-WB": ["Bengali"], "IN-OR": ["Odia"], "IN-AS": ["Assamese"],
  "IN-RJ": ["Rajasthani", "Hindi"], "IN-BR": ["Bhojpuri", "Maithili", "Hindi"],
  "IN-UP": ["Hindi", "Bhojpuri"], "IN-DL": ["Hindi", "Punjabi"],
  "IN-GA": ["Konkani"], "IN-SK": ["Nepali"], "IN-MP": ["Hindi"],
  "IN-TR": ["Bengali", "Kokborok"], "IN-JK": ["Kashmiri", "Dogri"],
};

export interface MusicArea { country: string; state?: string; name: string }

export function regionalPlaylistQueries(area: MusicArea | null): string[] {
  if (!area) return [];
  return (area.state && stateLanguages[area.state]) || [area.name];
}
