// Room colours on the floor plan. Rooms keep a swatch's name, or a custom
// "#rrggbb", and the plan mixes it into the theme's own tile colours, so a
// coloured room stays a quiet tint in every theme.

export const SWATCHES = [
  { id: "rose", name: "Rose" },
  { id: "amber", name: "Amber" },
  { id: "lime", name: "Lime" },
  { id: "teal", name: "Teal" },
  { id: "blue", name: "Blue" },
  { id: "violet", name: "Violet" },
] as const;

export type SwatchId = (typeof SWATCHES)[number]["id"];

const HEX = /^#[0-9a-f]{6}$/i;

export const isSwatch = (color: string | null | undefined): color is SwatchId =>
  SWATCHES.some((s) => s.id === color);

export const isCustom = (color: string | null | undefined): color is string => !!color && HEX.test(color);

/** The CSS colour behind a room's colour, or null for the theme's own. */
export function roomHue(color: string | null | undefined): string | null {
  if (isSwatch(color)) return `var(--swatch-${color})`;
  if (isCustom(color)) return color.toLowerCase();
  return null;
}

/** What to call a room's colour. */
export function colourName(color: string | null | undefined): string {
  if (isSwatch(color)) return SWATCHES.find((s) => s.id === color)!.name;
  if (isCustom(color)) return `Custom ${color.toLowerCase()}`;
  return "No colour";
}
