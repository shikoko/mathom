// Turns six picked colours into every token a theme sets, the way the four
// built-in themes were made: the neutrals are steps of the background's own
// hue, text fades towards the background but stays readable, and the accent
// tints the floor and walls of a chosen room. Light backgrounds step the
// other way. Any token can still be set by hand.

import { contrast, fromLch, lch, readable, type Lch } from "./colour";

/** The colours a theme is made from. */
export interface Base {
  bg: string;
  text: string;
  accent: string;
  danger: string;
  ok: string;
  notice: string;
}

export const PICKED: (keyof Base)[] = ["bg", "text", "accent", "danger", "ok", "notice"];

/** Every token a theme writes out, in the order src/themes.css lists them. */
export const TOKENS = [
  "bg",
  "surface-1",
  "surface-2",
  "surface-3",
  "surface-4",
  "surface-5",
  "text-strong",
  "text",
  "text-2",
  "muted",
  "faint",
  "ghost",
  "accent",
  "accent-ink",
  "accent-floor",
  "accent-wall",
  "accent-wall-dark",
  "danger",
  "ok",
  "notice",
  "tile",
  "tile-hover",
  "tile-wall",
  "tile-wall-dark",
  "tile-dot",
  "grid-dot",
  "pin",
] as const;

export type Token = (typeof TOKENS)[number];
export type Tokens = Record<Token, string>;

/** Status colours that read well on a dark and on a light background. */
export const STATUS = {
  dark: { danger: "#ff6b7a", ok: "#3ee58a", notice: "#ffad1f" },
  light: { danger: "#c93545", ok: "#16864a", notice: "#a86b00" },
};

export const isLight = (bg: string) => lch(bg).l > 0.55;

/** Themes to start from: the built-in ones' picks, and a light one. */
export const STARTS: { id: string; name: string; base: Base }[] = [
  { id: "ion", name: "Ion", base: { bg: "#0a0c11", text: "#e5e9f2", accent: "#38d9ff", danger: "#ff6b7a", ok: "#3ee58a", notice: "#ffad1f" } },
  { id: "ember", name: "Ember", base: { bg: "#0f0f10", text: "#ededef", accent: "#ff6a1a", danger: "#ff5f5f", ok: "#5fd36b", notice: "#ffad1f" } },
  { id: "sodium", name: "Sodium", base: { bg: "#100e0b", text: "#f1eadf", accent: "#ffb21e", danger: "#ff6a55", ok: "#8fd35c", notice: "#ffad1f" } },
  { id: "phosphor", name: "Phosphor", base: { bg: "#0a0f0c", text: "#e3efe7", accent: "#3df58e", danger: "#ff6b6b", ok: "#3df58e", notice: "#ffad1f" } },
  { id: "paper", name: "Paper", base: { bg: "#f2efe8", text: "#1f1d1a", accent: "#c2410c", ...STATUS.light } },
];

/** How far each neutral sits from the background, in OKLCH lightness. */
const STEPS: [Token, number][] = [
  ["surface-1", 0.02],
  ["surface-2", 0.041],
  ["surface-3", 0.076],
  ["surface-4", 0.114],
  ["surface-5", 0.172],
  ["tile", 0.072],
  ["tile-hover", 0.101],
  ["tile-dot", 0.165],
  ["grid-dot", 0.11],
  ["pin", 0.295],
];

/** How far each text step fades towards the background, and how readable it must stay on a card. */
const FADES: [Token, number, number][] = [
  ["text-2", 0.13, 7],
  ["muted", 0.29, 4.5],
  ["faint", 0.39, 3.5],
  ["ghost", 0.73, 1.4],
];

const towards = (a: Lch, b: Lch, t: number): Lch => ({
  l: a.l + (b.l - a.l) * t,
  c: a.c + (b.c - a.c) * t,
  h: a.c < 0.005 ? b.h : a.h,
});

export function derive(base: Base, overrides: Partial<Tokens> = {}): Tokens {
  const bg = lch(base.bg);
  // Light backgrounds step down, and need slightly bigger steps to show.
  const dir = bg.l > 0.55 ? -1.15 : 1;
  const t = { bg: base.bg } as Tokens;

  for (const [token, step] of STEPS) {
    t[token] = fromLch({ l: bg.l + dir * step, c: Math.min(0.06, bg.c * (1 + step * 6)), h: bg.h });
  }
  // A room's walls are always darker than its floor, so it reads as raised
  // on a light background too.
  const floor = lch(overrides.tile ?? t.tile).l;
  t["tile-wall"] = fromLch({ l: floor - 0.028 * Math.abs(dir), c: Math.min(0.06, bg.c * 1.3), h: bg.h });
  t["tile-wall-dark"] = fromLch({ l: floor - 0.045 * Math.abs(dir), c: Math.min(0.06, bg.c * 1.2), h: bg.h });
  // Text is measured against the card it sits on, as set.
  const card = overrides["surface-2"] ?? t["surface-2"];

  const text = lch(base.text);
  t.text = base.text;
  t["text-strong"] = fromLch({
    l: dir < 0 ? Math.max(0.08, text.l - 0.06) : Math.min(0.99, text.l + 0.05),
    c: text.c * 0.7,
    h: text.h,
  });
  for (const [token, fade, ratio] of FADES) {
    t[token] = readable(fromLch(towards(text, bg, fade)), card, ratio);
  }

  const accent = lch(base.accent);
  t.accent = base.accent;
  // Dark words on a bright accent, light words on a deep one: whichever reads better.
  const inks = [
    fromLch({ l: 0.2, c: Math.min(0.05, accent.c * 0.3), h: accent.h }),
    fromLch({ l: 0.985, c: 0.01, h: accent.h }),
  ];
  t["accent-ink"] = inks.sort((a, b) => contrast(b, base.accent) - contrast(a, base.accent))[0];
  const tint = (step: number, most: number, share: number) =>
    fromLch({ l: bg.l + dir * step, c: Math.min(most, accent.c * share + bg.c * 0.5), h: accent.h });
  t["accent-floor"] = tint(0.095, 0.042, 0.22);
  t["accent-wall"] = tint(0.18, 0.065, 0.33);
  t["accent-wall-dark"] = tint(0.13, 0.05, 0.25);

  t.danger = readable(base.danger, base.bg, 3.5);
  t.ok = readable(base.ok, base.bg, 3);
  t.notice = readable(base.notice, base.bg, 3);

  return { ...t, ...overrides };
}

/** A theme as CSS: every token, and the shared ones a light theme sees differently. */
export function css(selector: string, tokens: Tokens): string {
  const lines = TOKENS.map((token) => `  --${token}: ${tokens[token]};`);
  if (isLight(tokens.bg)) {
    // Softer shadows, tinted like the background, and light browser controls.
    const bg = lch(tokens.bg);
    const shade = fromLch({ l: 0.25, c: bg.c * 2, h: bg.h });
    lines.push(`  --shadow: color-mix(in srgb, ${shade} 40%, transparent);`, "  color-scheme: light;");
  }
  return `${selector} {\n${lines.join("\n")}\n}`;
}

export interface Check {
  name: string;
  ratio: number;
  need: number;
}

/** The pairs that have to stay easy to read, with their contrast and what they need. */
export function checks(t: Tokens): Check[] {
  return [
    { name: "Text on cards", ratio: contrast(t.text, t["surface-2"]), need: 7 },
    { name: "Labels", ratio: contrast(t.muted, t["surface-2"]), need: 4.5 },
    { name: "Hints", ratio: contrast(t.faint, t["surface-2"]), need: 3 },
    { name: "Accent", ratio: contrast(t.accent, t.bg), need: 3 },
    { name: "Words on the accent", ratio: contrast(t["accent-ink"], t.accent), need: 4.5 },
    { name: "Warnings", ratio: contrast(t.danger, t.bg), need: 3 },
  ];
}

/**
 * Makes failing checks pass, changing as little as it can: the text and
 * accent picks move in lightness, and the words on the accent are set by
 * hand when what's worked out isn't enough. Hand-set colours that fail are
 * left alone; they were set on purpose.
 */
export function fix(base: Base, overrides: Partial<Tokens>): { base: Base; overrides: Partial<Tokens> } {
  const before = derive(base, overrides);
  const next = {
    ...base,
    text: readable(base.text, before["surface-2"], 7),
    accent: readable(base.accent, base.bg, 3),
  };
  const after = derive(next, overrides);
  const ink = readable(after["accent-ink"], after.accent, 4.5);
  return { base: next, overrides: ink === after["accent-ink"] || overrides["accent-ink"] ? overrides : { ...overrides, "accent-ink": ink } };
}
