// PDFs, through pdf.js: drawing a page, reading the words off every page
// so they can be found, and where words looked for sit on a page so they
// can be lit. pdf.js is loaded the first time a PDF is, and the files it
// fetches by name (fonts, character maps, image decoders for scans) are
// copied beside the app's own (see vite.config.ts).

import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import type { TextItem } from "pdfjs-dist/types/src/display/api";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { words } from "../search-words";

const lib = () =>
  import("pdfjs-dist").then((pdfjs) => {
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
    return pdfjs;
  });

const BASE = `${import.meta.env.BASE_URL}pdfjs/`;

/** Open PDFs by URL, kept while their paper might show again. */
const open = new Map<string, { doc: Promise<PDFDocumentProxy>; close: () => void }>();
const MAX_OPEN = 8;

export function openPdf(url: string): Promise<PDFDocumentProxy> {
  const known = open.get(url);
  if (known) return known.doc;
  const task = lib().then((pdfjs) =>
    pdfjs.getDocument({
      url,
      wasmUrl: `${BASE}wasm/`,
      standardFontDataUrl: `${BASE}standard_fonts/`,
      cMapUrl: `${BASE}cmaps/`,
      iccUrl: `${BASE}iccs/`,
      enableXfa: false,
    }),
  );
  const doc = task.then((t) => t.promise);
  doc.catch(() => open.delete(url));
  open.set(url, { doc, close: () => void task.then((t) => t.destroy()).catch(() => {}) });
  // Let go of the oldest.
  for (const [old, kept] of [...open].slice(0, Math.max(0, open.size - MAX_OPEN))) {
    open.delete(old);
    kept.close();
  }
  return doc;
}

const isText = (item: unknown): item is TextItem => typeof (item as TextItem).str === "string";

/** The words on each page, first page first, as one line of text each. */
export async function readPages(url: string): Promise<string[]> {
  const doc = await openPdf(url);
  const pages: string[] = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const content = await page.getTextContent();
    pages.push(
      content.items
        .filter(isText)
        .map((item) => item.str + (item.hasEOL ? "\n" : ""))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim(),
    );
    page.cleanup();
  }
  return pages;
}

/** A box on a drawn page, in CSS pixels from its top left. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Draws a page to fit `width` CSS pixels across, sharp on this screen, and
 * says where words are on it: the run of `phrase`'s words, like a quote, if
 * it's there, or else every word starting with any of `find`. One draw at
 * a time on a canvas: pdf.js refuses a second while the first runs.
 */
export async function drawPage(
  page: PDFPageProxy,
  canvas: HTMLCanvasElement,
  width: number,
  find: string[],
  phrase: string[] = [],
): Promise<{ height: number; boxes: Box[] }> {
  const pdfjs = await lib();
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: width / base.width });
  const ratio = Math.min(window.devicePixelRatio || 1, 3);
  canvas.width = Math.floor(viewport.width * ratio);
  canvas.height = Math.floor(viewport.height * ratio);
  canvas.style.width = `${viewport.width}px`;
  canvas.style.height = `${viewport.height}px`;
  await page.render({
    canvas,
    viewport,
    transform: ratio === 1 ? undefined : [ratio, 0, 0, ratio, 0, 0],
  }).promise;
  if (!find.length && !phrase.length) return { height: viewport.height, boxes: [] };
  const content = await page.getTextContent();
  const items = content.items.filter(isText).filter((item) => item.str.trim());
  const boxAt = (item: TextItem, start: number, end: number): Box => {
    const tx = pdfjs.Util.transform(viewport.transform, item.transform);
    const size = Math.hypot(tx[2], tx[3]);
    const across = item.width * viewport.scale;
    return {
      x: tx[4] + (across * start) / item.str.length - 2,
      y: tx[5] - size * 0.9 - 2,
      w: (across * (end - start)) / item.str.length + 4,
      h: size * 1.15 + 4,
    };
  };
  const run = phraseAt(
    items.map((item) => item.str),
    phrase,
  );
  if (run.length) return { height: viewport.height, boxes: run.map(([n, start, end]) => boxAt(items[n], start, end)) };
  const boxes = items.flatMap((item) => wordsAt(item.str, find).map(([start, end]) => boxAt(item, start, end)));
  return { height: viewport.height, boxes };
}

/**
 * Where a run of words is across a page's pieces of text, in order, as
 * [piece, start, end] for each of its words; none when it isn't there.
 */
export function phraseAt(pieces: string[], phrase: string[]): [number, number, number][] {
  if (!phrase.length) return [];
  const all = pieces.flatMap((text, n) =>
    [...text.matchAll(/[\p{L}\p{N}]+/gu)].map((m) => ({ n, start: m.index, end: m.index + m[0].length, word: words(m[0])[0] })),
  );
  for (let i = 0; i + phrase.length <= all.length; i++) {
    if (phrase.every((w, k) => all[i + k].word === w)) {
      return all.slice(i, i + phrase.length).map((w): [number, number, number] => [w.n, w.start, w.end]);
    }
  }
  return [];
}

/** Where words in `text` start with any of `find`: [start, end) of each. */
export function wordsAt(text: string, find: string[]): [number, number][] {
  const out: [number, number][] = [];
  for (const match of text.matchAll(/[\p{L}\p{N}]+/gu)) {
    const [folded] = words(match[0]);
    if (folded && find.some((f) => folded.startsWith(f))) {
      out.push([match.index, match.index + match[0].length]);
    }
  }
  return out;
}

/** The longest side of a page drawn for the assistant, as it's sent photos (see the Rust `EDGE`). */
const EDGE = 1568;

/**
 * A scanned page drawn for the assistant to read, which has no words of its
 * own: a JPEG in base64 no more than `EDGE` pixels on its longest side.
 */
export async function pagePicture(url: string, n: number): Promise<{ jpeg: string; width: number; height: number }> {
  const doc = await openPdf(url);
  const page = await doc.getPage(n);
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: EDGE / Math.max(base.width, base.height) });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  await page.render({ canvas, viewport }).promise;
  const jpeg = canvas.toDataURL("image/jpeg", 0.85).split(",")[1] ?? "";
  page.cleanup();
  return { jpeg, width: canvas.width, height: canvas.height };
}
