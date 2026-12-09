// Themes people make, as data: what one holds, reading one from storage or
// a file, and writing one as a file to share.

import { HEX } from "./colour";
import { PICKED, TOKENS, isLight, type Base, type Token, type Tokens } from "./derive";

export interface CustomTheme {
  id: string;
  name: string;
  base: Base;
  /** Tokens set by hand instead of worked out. */
  overrides: Partial<Tokens>;
}

/** What a theme file says it is, and its format's version. */
const FORMAT = "mathom-theme";

export const isCustomId = (id: string) => /^custom-[a-z0-9-]{1,40}$/.test(id);
export const newId = () => `custom-${crypto.randomUUID().slice(0, 8)}`;

/** What to say under a made theme's name. */
export const describe = (t: CustomTheme) => (isLight(t.base.bg) ? "Light, made by you" : "Dark, made by you");

/** A theme read from storage or a file, or null when it isn't one. */
export function parse(data: unknown, id = newId()): CustomTheme | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  const base = d.base as Record<string, unknown> | undefined;
  if (!base || !PICKED.every((key) => typeof base[key] === "string" && HEX.test(base[key] as string))) return null;
  const overrides: Partial<Tokens> = {};
  for (const [token, value] of Object.entries((d.overrides as object) ?? {})) {
    if ((TOKENS as readonly string[]).includes(token) && typeof value === "string" && HEX.test(value)) {
      overrides[token as Token] = value.toLowerCase();
    }
  }
  const name = typeof d.name === "string" && d.name.trim() ? d.name.trim().slice(0, 40) : "Imported theme";
  return {
    id,
    name,
    base: Object.fromEntries(PICKED.map((key) => [key, (base[key] as string).toLowerCase()])) as unknown as Base,
    overrides,
  };
}

/** A theme as a file to share: its name, its picks and anything set by hand. */
export function toFile(t: CustomTheme): string {
  return JSON.stringify({ format: FORMAT, version: 1, name: t.name, base: t.base, overrides: t.overrides }, null, 2) + "\n";
}

export function fromFile(text: string): CustomTheme {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("That file isn't a MATHOM theme.");
  }
  const theme = (data as { format?: unknown })?.format === FORMAT ? parse(data) : null;
  if (!theme) throw new Error("That file isn't a MATHOM theme.");
  return theme;
}
