// The MATHOM wordmark as the setup draws it: the name in 5×7 LED cells, the
// unlit ones showing like a departures board, then the two-by-two cursor in
// the accent (as src/lib/components/Logo.svelte draws it in the app). While
// MATHOM installs, the cursor writes the name column by column; while it's
// uninstalled, it takes it away again.

const GLYPHS: Record<string, string> = {
  M: "10001110111010110101100011000110001",
  A: "01110100011000111111100011000110001",
  T: "11111001000010000100001000010000100",
  H: "10001100011000111111100011000110001",
  O: "01110100011000110001100011000101110",
};

const NAME = "MATHOM";

/** Columns of the name: five for each letter and a blank one after it. */
export const COLUMNS = NAME.length * 6;

export interface Wordmark {
  /** How many columns of the name are lit, from the left: 0 to COLUMNS. */
  written?: number;
  /** The distance from one cell to the next, in pixels. */
  pitch?: number;
  /** The cursor blinks, as it does when nothing is happening. */
  blink?: boolean;
  /** The cursor is red: something went wrong. */
  error?: boolean;
}

/** The wordmark as an SVG element, in markup. */
export function wordmark({ written = COLUMNS, pitch = 9, blink = true, error = false }: Wordmark = {}): string {
  // Each cell is a square a third of the pitch smaller, so the gaps stay
  // crisp, as in the app's logo.
  const size = Math.round((pitch * 2) / 3);
  // The cursor sits just after what's written.
  const cursor = Math.max(0, Math.min(COLUMNS, Math.round(written)));
  const cells: string[] = [];
  [...NAME].forEach((letter, n) => {
    const glyph = GLYPHS[letter];
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 6; col++) {
        const column = n * 6 + col;
        // Under the cursor, the cursor is drawn instead.
        if (row >= 5 && (column === cursor || column === cursor + 1)) continue;
        const on = col < 5 && column < cursor && glyph[row * 5 + col] === "1";
        cells.push(`<rect x="${column * pitch}" y="${row * pitch}" width="${size}" height="${size}"${on ? ' class="on"' : ""}/>`);
      }
    }
  });
  const stop = [0, 1]
    .flatMap((dx) => [5, 6].map((row) => `<rect x="${(cursor + dx) * pitch}" y="${row * pitch}" width="${size}" height="${size}"/>`))
    .join("");
  const width = (COLUMNS + 2) * pitch - (pitch - size);
  const height = 7 * pitch - (pitch - size);
  return `<svg class="wordmark" role="img" aria-label="MATHOM" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    ${cells.join("")}
    <g class="cursor${blink ? " blink" : ""}${error ? " error" : ""}">${stop}</g>
  </svg>`;
}
