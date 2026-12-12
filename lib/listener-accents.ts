import { CUSTOM_PALETTES, mixColor } from "./customization";

type AccentColour = { name: string; light: string; dark: string };

const originals: AccentColour[] = [
  { name: "Blue", light: "#1559ad", dark: "#8bbcff" },
  { name: "Violet", light: "#713eb4", dark: "#c9a7ff" },
  { name: "Rose", light: "#aa315d", dark: "#ff9fbe" },
  { name: "Amber", light: "#895100", dark: "#ffc468" },
];

export const accentColours = [
  ...originals,
  ...CUSTOM_PALETTES.map(({ name, accent }) => ({
    name,
    light: mixColor(accent, "#000000", 0.49),
    dark: mixColor(accent, "#ffffff", 0.42),
  })),
];

export const accentByName = new Map(accentColours.map(colour => [colour.name, colour]));

export const accentGroups = new Map<string, AccentColour[]>();
for (const colour of accentColours) {
  const family = colour.name.includes(" ") ? colour.name.split(" ")[0] : "Originals";
  const group = accentGroups.get(family);
  if (group) group.push(colour);
  else accentGroups.set(family, [colour]);
}
