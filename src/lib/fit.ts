// Making text fit where room is tight, like a widget on Home. A widget works
// out what fits its size before it draws it: how many rows, which figures,
// how big a number can be. Text that can still run long, like a thing's
// name, sits in `.one-line` or `.few-lines` (app.css), which end it in "…"
// rather than mid-word, and `showCutText` shows the whole of it on hover.

/** JetBrains Mono's letters are all 0.6em wide, so a mono figure's width is known before it's drawn. */
const MONO = 0.6;

/** How wide `text` is in the mono font at `px`, with `tracking` (letter spacing, in em). */
export function monoWidth(text: string, px: number, tracking = 0): number {
  return [...text].length * (MONO + tracking) * px;
}

/** The biggest size, from `min` up to `max`, at which a mono figure fits `width`. */
export function figureSize(text: string, width: number, max: number, min = 10): number {
  const fits = width / Math.max(1, [...text].length * MONO);
  return Math.max(min, Math.min(max, fits));
}

let canvas: CanvasRenderingContext2D | null | undefined;

/** How wide `text` is in the interface's own font, at `px` and `weight`. */
export function textWidth(text: string, px: number, weight = 400): number {
  canvas ??= typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
  if (!canvas) return text.length * px * 0.55;
  const family = getComputedStyle(document.documentElement).getPropertyValue("--font").trim() || "sans-serif";
  canvas.font = `${weight} ${px}px ${family}`;
  return canvas.measureText(text).width;
}

/**
 * A thing's name, kept on one line when it's short enough to, so wrapping
 * moves all of it to the next line instead of splitting it.
 */
export function keepWhole(name: string, most = 24): string {
  return [...name].length <= most ? name.replace(/ /g, " ") : name;
}

/** Whether a `.one-line` or `.few-lines` box is cutting its text short. */
const isCut = (el: HTMLElement) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;

/**
 * Gives every `.one-line` and `.few-lines` that's cutting its text short a
 * tooltip with the whole text, while it's pointed at. Set once, on the page.
 * A box with a title of its own keeps it.
 */
export function showCutText(root: Document | HTMLElement = document): () => void {
  const over = (event: Event) => {
    const el = (event.target as Element | null)?.closest<HTMLElement>(".one-line, .few-lines");
    if (!el) return;
    const ours = "cut" in el.dataset;
    if (el.title && !ours) return;
    if (isCut(el)) {
      el.title = el.textContent?.replace(/\s+/g, " ").trim() ?? "";
      el.dataset.cut = "";
    } else if (ours) {
      el.removeAttribute("title");
      delete el.dataset.cut;
    }
  };
  root.addEventListener("pointerover", over);
  return () => root.removeEventListener("pointerover", over);
}
