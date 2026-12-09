// Colour maths for making themes: OKLCH (lightness, chroma, hue), which
// steps evenly to the eye, and WCAG contrast, which says what's readable.

export interface Lch {
  l: number;
  c: number;
  h: number;
}

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const fromLinear = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

export const HEX = /^#[0-9a-f]{6}$/i;

export function rgb(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
}

export function hex([r, g, b]: [number, number, number]): string {
  return (
    "#" +
    [r, g, b]
      .map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0"))
      .join("")
  );
}

function oklab(hexColour: string): [number, number, number] {
  const [r, g, b] = rgb(hexColour).map(toLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function linearFromOklab(L: number, a: number, b: number): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

export function lch(hexColour: string): Lch {
  const [l, a, b] = oklab(hexColour);
  return { l, c: Math.hypot(a, b), h: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 };
}

/** The colour, with its chroma lowered until the screen can show it. */
export function fromLch({ l, c, h }: Lch): string {
  l = Math.min(1, Math.max(0, l));
  const rad = (h * Math.PI) / 180;
  for (let chroma = c; ; chroma *= 0.94) {
    const lin = linearFromOklab(l, chroma * Math.cos(rad), chroma * Math.sin(rad));
    if (lin.every((v) => v >= -0.0005 && v <= 1.0005) || chroma < 0.0005) {
      return hex(lin.map((v) => fromLinear(Math.min(1, Math.max(0, v)))) as [number, number, number]);
    }
  }
}

export function luminance(hexColour: string): number {
  const [r, g, b] = rgb(hexColour).map(toLinear);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast, from 1 (none) to 21 (black on white). */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** How far apart two colours look: 0 is the same, 2 is about the smallest step you'd notice. */
export function distance(a: string, b: string): number {
  const [l1, a1, b1] = oklab(a);
  const [l2, a2, b2] = oklab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2) * 100;
}

/** Moves a colour's lightness away from a background until it reaches a contrast. */
export function readable(colour: string, on: string, ratio: number): string {
  if (contrast(colour, on) >= ratio) return colour;
  const c = lch(colour);
  const away = lch(on).l < 0.5 ? 1 : -1;
  for (let l = c.l; l >= 0 && l <= 1; l += away * 0.01) {
    const next = fromLch({ ...c, l });
    if (contrast(next, on) >= ratio) return next;
  }
  return away > 0 ? "#ffffff" : "#000000";
}
