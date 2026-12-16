// Draws the README's LED signs as SVG, in the 5×7 dot-matrix look of the
// app's wordmark (src/lib/components/Logo.svelte): unlit cells show faintly,
// like a departures board.
//
//     node docs/images/led.mjs
//
// writes work-in-progress.svg and progress.svg next to this file. To change
// what the progress board says, edit BOARD below and run it again.
import { writeFileSync } from "node:fs";

/** What the progress board shows, top to bottom. */
const BOARD = [
  ["INVENTORY", "WORKS"],
  ["SEARCH", "WORKS"],
  ["HOUSE PLAN", "WORKS"],
  ["3D HOUSE", "BETA"],
  ["RENEWALS", "BETA"],
  ["AI ASSISTANT", "BETA"],
  ["AI APPS", "BETA"],
  ["VAULT", "BETA"],
  ["INSTALLERS", "BETA"],
  ["DOCUMENTS", "DESIGNING"],
  ["SYNC", "DESIGNING"],
];

// The Ion theme's colours, with Sodium's amber for the roadworks.
const BG = "#0a0c11";
const OFF = "#1e232d";
const TEXT = "#f7f9ff";
const ACCENT = "#38d9ff";
const AMBER = "#ffb21e";
const DIM = "#5d6573";
const STATUS = { WORKS: ACCENT, BETA: ACCENT, BUILDING: AMBER, DESIGNING: AMBER, NEXT: TEXT, LATER: DIM };

// Five columns by seven rows, top row first. M, A, T, H and O match the
// wordmark's.
const GLYPHS = {
  A: "01110 10001 10001 11111 10001 10001 10001",
  B: "11110 10001 10001 11110 10001 10001 11110",
  C: "01110 10001 10000 10000 10000 10001 01110",
  D: "11110 10001 10001 10001 10001 10001 11110",
  E: "11111 10000 10000 11110 10000 10000 11111",
  F: "11111 10000 10000 11110 10000 10000 10000",
  G: "01110 10001 10000 10111 10001 10001 01111",
  H: "10001 10001 10001 11111 10001 10001 10001",
  I: "01110 00100 00100 00100 00100 00100 01110",
  J: "00111 00010 00010 00010 00010 10010 01100",
  K: "10001 10010 10100 11000 10100 10010 10001",
  L: "10000 10000 10000 10000 10000 10000 11111",
  M: "10001 11011 10101 10101 10001 10001 10001",
  N: "10001 10001 11001 10101 10011 10001 10001",
  O: "01110 10001 10001 10001 10001 10001 01110",
  P: "11110 10001 10001 11110 10000 10000 10000",
  Q: "01110 10001 10001 10001 10101 10010 01101",
  R: "11110 10001 10001 11110 10100 10010 10001",
  S: "01111 10000 10000 01110 00001 00001 11110",
  T: "11111 00100 00100 00100 00100 00100 00100",
  U: "10001 10001 10001 10001 10001 10001 01110",
  V: "10001 10001 10001 10001 10001 01010 00100",
  W: "10001 10001 10001 10101 10101 10101 01010",
  X: "10001 10001 01010 00100 01010 10001 10001",
  Y: "10001 10001 01010 00100 00100 00100 00100",
  Z: "11111 00001 00010 00100 01000 10000 11111",
  0: "01110 10001 10011 10101 11001 10001 01110",
  1: "00100 01100 00100 00100 00100 00100 01110",
  2: "01110 10001 00001 00010 00100 01000 11111",
  3: "11111 00010 00100 00010 00001 10001 01110",
  4: "00010 00110 01010 10010 11111 00010 00010",
  5: "11111 10000 11110 00001 00001 10001 01110",
  6: "00110 01000 10000 11110 10001 10001 01110",
  7: "11111 00001 00010 00100 01000 01000 01000",
  8: "01110 10001 10001 01110 10001 10001 01110",
  9: "01110 10001 10001 01111 00001 00010 01100",
  "-": "00000 00000 00000 11111 00000 00000 00000",
  ".": "00000 00000 00000 00000 00000 01100 01100",
  " ": "00000 00000 00000 00000 00000 00000 00000",
};

/** The lit cells of a line of text, as [column, row] from its top left. */
function lit(text) {
  const cells = [];
  [...text].forEach((letter, n) => {
    const rows = GLYPHS[letter].split(" ");
    rows.forEach((bits, row) => {
      [...bits].forEach((bit, col) => {
        if (bit === "1") cells.push([n * 6 + col, row]);
      });
    });
  });
  return cells;
}

/** Columns a line of text takes, without the blank column after the last letter. */
const span = (text) => text.length * 6 - 1;

/** One LED cell, as part of a path: a square a unit smaller than the pitch, so the gaps stay crisp. */
function cell(pitch, col, row) {
  return `M${col * pitch} ${row * pitch}h${pitch - 1}v${pitch - 1}h${1 - pitch}z`;
}

/** Cells drawn in one colour. */
function cells(list, fill, attrs = "") {
  return `<path fill="${fill}"${attrs} d="${list.join("")}"/>`;
}

/** Every cell of the panel, unlit, as a repeating pattern. */
function panel(pitch, cols, rows) {
  return `<defs><pattern id="off" width="${pitch}" height="${pitch}" patternUnits="userSpaceOnUse"><rect width="${pitch - 1}" height="${pitch - 1}" fill="${OFF}"/></pattern></defs>
<rect width="${cols * pitch}" height="${rows * pitch}" fill="url(#off)"/>`;
}

function svg({ width, height, label, style, body }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${label}">
<title>${label}</title>
<style>${style}
@media (prefers-reduced-motion: reduce) { * { animation: none !important; } }</style>
<rect width="${width}" height="${height}" rx="12" fill="${BG}"/>
${body}
</svg>
`;
}

const BLINK = `.blink { animation: blink 1.06s steps(1, end) infinite; }
@keyframes blink { 50% { opacity: 0; } }`;

/** "WORK IN PROGRESS" between two bands of roadworks stripes that march along. */
function workInProgress() {
  const pitch = 8;
  const pad = 1; // cells of unlit margin around everything
  const band = 4; // rows of stripes
  const gap = 2; // rows between the stripes and the text
  const text = "WORK IN PROGRESS";
  const cols = 112;
  const rows = pad + band + gap + 7 + gap + band + pad;
  const width = cols * pitch;
  const height = rows * pitch;
  const inset = 16; // px between the panel and the sign's edge

  // Stripes lean like roadworks chevrons. The lit pattern repeats every 8
  // columns, so sliding it 8 columns along loops without a jump.
  const period = 8;
  const stripes = (top) => {
    const out = [];
    for (let row = 0; row < band; row++) {
      for (let col = -period; col < cols - 2 * pad; col++) {
        if ((((col + row) % period) + period) % period < period / 2) out.push(cell(pitch, pad + col, top + row));
      }
    }
    return out;
  };
  const top = pad;
  const bottom = pad + band + gap + 7 + gap;
  const clip = (y) => `<rect x="${pad * pitch}" y="${y * pitch}" width="${(cols - 2 * pad) * pitch}" height="${band * pitch}"/>`;

  const textRow = pad + band + gap;
  const left = Math.floor((cols - span(text) - 3) / 2);
  const letters = lit(text).map(([col, row]) => cell(pitch, left + col, textRow + row));
  // A two-by-two full stop that blinks like a text cursor, as in the wordmark.
  const stopCol = left + span(text) + 2;
  const stop = [0, 1].flatMap((dx) => [5, 6].map((dy) => cell(pitch, stopCol + dx, textRow + dy)));

  const style = `.march { animation: march 2.4s steps(${period}, end) infinite; }
@keyframes march { to { transform: translateX(${period * pitch}px); } }
${BLINK}`;

  return svg({
    width: width + 2 * inset,
    height: height + 2 * inset,
    label: "Work in progress",
    style,
    body: `<defs><clipPath id="bands">${clip(top)}${clip(bottom)}</clipPath></defs>
<g transform="translate(${inset} ${inset})">
${panel(pitch, cols, rows)}
<g clip-path="url(#bands)">${cells([...stripes(top), ...stripes(bottom)], AMBER, ' class="march"')}</g>
${cells(letters, TEXT)}
${cells(stop, AMBER, ' class="blink"')}
</g>`,
  });
}

/** A departures board of what works and what's coming. */
function progressBoard() {
  const pitch = 5;
  const pad = 2;
  const lineGap = 3; // rows between lines
  const nameCols = Math.max(...BOARD.map(([name]) => span(name)));
  const statusCols = Math.max(...BOARD.map(([, status]) => span(status)));
  const between = 12;
  const cols = pad + nameCols + between + statusCols + pad;
  const rows = pad + BOARD.length * 7 + (BOARD.length - 1) * lineGap + pad;
  const width = cols * pitch;
  const height = rows * pitch;
  const inset = 14;

  const lines = BOARD.map(([name, status], n) => {
    const row = pad + n * (7 + lineGap);
    const nameCells = lit(name).map(([c, r]) => cell(pitch, pad + c, row + r));
    // Statuses line up on the right, like times on a departures board.
    const statusLeft = cols - pad - span(status);
    const statusCells = lit(status).map(([c, r]) => cell(pitch, statusLeft + c, row + r));
    return `${cells(nameCells, TEXT)}${cells(statusCells, STATUS[status])}`;
  }).join("\n");

  const label = `Progress: ${BOARD.map(([name, status]) => `${name.toLowerCase()} ${status.toLowerCase()}`).join(", ")}`;

  return svg({
    width: width + 2 * inset,
    height: height + 2 * inset,
    label,
    style: BLINK,
    body: `<g transform="translate(${inset} ${inset})">
${panel(pitch, cols, rows)}
${lines}
</g>`,
  });
}

const here = new URL(".", import.meta.url);
writeFileSync(new URL("work-in-progress.svg", here), workInProgress());
writeFileSync(new URL("progress.svg", here), progressBoard());
