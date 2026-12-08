// The colour themes. Their tokens are in src/themes.css, one block each.

export const THEMES = [
  { id: "ion", name: "Ion", note: "Blue-black, electric cyan" },
  { id: "ember", name: "Ember", note: "Graphite, orange" },
  { id: "sodium", name: "Sodium", note: "Warm black, amber" },
  { id: "phosphor", name: "Phosphor", note: "Green-black, terminal green" },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];

export const DEFAULT_THEME: ThemeId = "ion";

export function isTheme(value: unknown): value is ThemeId {
  return THEMES.some((t) => t.id === value);
}
