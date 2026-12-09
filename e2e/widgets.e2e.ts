// Every widget, at every size it can be, keeps its text whole: nothing cut
// off at the card's edge or a box's, and nothing drawn over other text. Text
// that ends in "…" in `.one-line` or `.few-lines` is fine: that's what those
// are for (see CONTRIBUTING.md, "Widgets").
//
// Each widget goes on Home at its smallest, default and largest size, and
// narrowest-tallest and widest-lowest, in the smallest window, the default
// one and a big one, and in the gallery's previews. With the sample library
// and with ?long, which makes every name and price run long.

import { expect, test, type Page } from "@playwright/test";
import { COLS, KINDS, ROWS, WIDGETS, type Cells, type WidgetKind } from "../src/lib/widgets";

const WINDOWS = [
  { width: 960, height: 640 },
  { width: 1280, height: 840 },
  { width: 1920, height: 1080 },
];
const DATA = ["", "?long"];
const HOUSE = WIDGETS.house.min;

type Spot = Cells & { kind: WidgetKind };

/** The sizes each widget is tried at. */
function sizes(kind: WidgetKind): { w: number; h: number }[] {
  const { min, size, max } = WIDGETS[kind];
  const all = [min, size, max, { w: min.w, h: max.h }, { w: max.w, h: min.h }];
  return all.filter((s, i) => all.findIndex((t) => t.w === s.w && t.h === s.h) === i);
}

function freeSpot(board: Spot[], w: number, h: number): { x: number; y: number } | null {
  for (let y = 0; y + h <= ROWS; y++) {
    for (let x = 0; x + w <= COLS; x++) {
      const clear = board.every((b) => x + w <= b.x || b.x + b.w <= x || y + h <= b.y || b.y + b.h <= y);
      if (clear) return { x, y };
    }
  }
  return null;
}

/** Every widget at every size, packed onto as few boards as they fit, each with the house. */
function boards(): Spot[][] {
  const left = KINDS.filter((k) => k !== "house").flatMap((kind) => sizes(kind).map((s) => ({ kind, ...s })));
  const out: Spot[][] = [];
  while (left.length) {
    const board: Spot[] = [];
    for (let i = 0; i < left.length; ) {
      const t = left[i];
      const at = board.some((b) => b.kind === t.kind) ? null : freeSpot(board, t.w, t.h);
      const spot = at && { ...t, ...at };
      if (spot && freeSpot([...board, spot], HOUSE.w, HOUSE.h)) {
        board.push(spot);
        left.splice(i, 1);
      } else i++;
    }
    if (!board.length) throw new Error(`${left[0].kind} at ${left[0].w}×${left[0].h} doesn't fit beside the house`);
    board.push({ kind: "house", ...freeSpot(board, HOUSE.w, HOUSE.h)!, ...HOUSE });
    out.push(board);
  }
  return out;
}

interface Problem {
  text: string;
  how: "cut" | "over";
  by: string;
}

/**
 * In the page: text inside `root` that's cut off by a box that hides what
 * spills out of it, other than `.one-line` and `.few-lines`, or that's drawn
 * over other text. A figure drawn as one image (role="img") counts as one
 * piece of text.
 */
function problems(root: Element): Problem[] {
  type Piece = { el: Element; text: string; rect: DOMRect; svg?: boolean };
  const pieces: Piece[] = [];
  const range = document.createRange();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!node.textContent?.trim() || !parent || parent.closest('svg, [aria-hidden="true"]')) continue;
    const img = parent.closest('[role="img"]');
    if (img) {
      if (!pieces.some((p) => p.el === img))
        pieces.push({ el: img, text: img.getAttribute("aria-label") ?? "", rect: img.getBoundingClientRect() });
      continue;
    }
    if (getComputedStyle(parent).visibility === "hidden" || !parent.getClientRects().length) continue;
    range.selectNodeContents(node);
    pieces.push({ el: parent, text: node.textContent.trim(), rect: range.getBoundingClientRect() });
  }
  for (const t of root.querySelectorAll("svg text"))
    pieces.push({ el: t.closest("svg")!, text: t.textContent?.trim() ?? "", rect: t.getBoundingClientRect(), svg: true });

  const clips = (el: Element) => {
    const s = getComputedStyle(el);
    return s.overflowX !== "visible" || s.overflowY !== "visible";
  };
  const out: Problem[] = [];
  const shown: { piece: Piece; left: number; right: number; top: number; bottom: number }[] = [];
  for (const piece of pieces) {
    const r = piece.rect;
    if (!r.width) continue;
    const box = { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    for (let el: Element | null = piece.svg ? piece.el.parentElement : piece.el; el && el !== root.parentElement; el = el.parentElement) {
      if (!clips(el)) continue;
      const a = el.getBoundingClientRect();
      const cut = r.right > a.right + 0.5 || r.left < a.left - 0.5 || r.bottom > a.bottom + 1 || r.top < a.top - 1;
      if (cut && !el.matches(".one-line, .few-lines"))
        out.push({ text: piece.text, how: "cut", by: el.className.toString().split(" ")[0] || el.tagName });
      Object.assign(box, {
        left: Math.max(box.left, a.left),
        right: Math.min(box.right, a.right),
        top: Math.max(box.top, a.top),
        bottom: Math.min(box.bottom, a.bottom),
      });
      if (cut) break;
    }
    if (!piece.svg) shown.push({ piece, ...box });
  }
  for (let i = 0; i < shown.length; i++) {
    for (let j = i + 1; j < shown.length; j++) {
      const [a, b] = [shown[i], shown[j]];
      if (a.piece.el.contains(b.piece.el) || b.piece.el.contains(a.piece.el)) continue;
      const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (x > 2 && y > 3) out.push({ text: `${a.piece.text} / ${b.piece.text}`, how: "over", by: "" });
    }
  }
  return out;
}

async function open(page: Page, data: string, board: Spot[] | null) {
  await page.addInitScript((saved) => {
    localStorage.setItem("mathom.first-run", "started");
    if (saved) localStorage.setItem("mathom.home-board", saved);
    else localStorage.removeItem("mathom.home-board");
  }, board && JSON.stringify(board));
  await page.goto(`/${data}`);
  await page.evaluate(() => document.fonts.ready);
}

const say = (where: string, found: Problem[]) =>
  found.map((p) => `${where}: "${p.text}" ${p.how === "cut" ? `is cut off by .${p.by}` : "overlaps"}`);

for (const window of WINDOWS) {
  for (const data of DATA) {
    const name = `${window.width}×${window.height}${data && `, ${data}`}`;

    test(`widgets on Home keep their text whole (${name})`, async ({ browser }) => {
      const found: string[] = [];
      for (const board of boards()) {
        const page = await browser.newPage({ viewport: window });
        await open(page, data, board);
        const widgets = board.filter((b) => b.kind !== "house");
        for (const w of widgets) await expect(page.locator(`.tile.kind-${w.kind} .content > *`).first()).toBeVisible();
        // Figures arrive a moment after the cards; wait for the layout to settle.
        let last: string[] = [];
        await expect
          .poll(
            async () => {
              last = [];
              for (const w of widgets) {
                const tile = page.locator(`.tile.kind-${w.kind}`);
                last.push(...say(`${w.kind} at ${w.w}×${w.h}`, await tile.evaluate(problems)));
              }
              return last;
            },
            { timeout: 4000, intervals: [300, 500, 1000] },
          )
          .toEqual([])
          .catch(() => found.push(...last));
        await page.close();
      }
      expect(found).toEqual([]);
    });

    test(`the gallery's previews keep their text whole (${name})`, async ({ browser }) => {
      const page = await browser.newPage({ viewport: window });
      await open(page, data, null);
      await page.getByRole("button", { name: "Arrange" }).click();
      await page.getByRole("button", { name: "Add widget" }).click();
      const choices = page.locator(".choice");
      await expect(choices.first()).toBeVisible();
      let last: string[] = [];
      await expect
        .poll(
          async () => {
            last = [];
            for (const choice of await choices.all()) {
              const title = (await choice.locator(":scope > .about > .name").textContent())?.replace(/\d+ × \d+$/, "").trim();
              last.push(...say(`${title} in the gallery`, await choice.locator(".preview").evaluate(problems)));
            }
            return last;
          },
          { timeout: 4000, intervals: [300, 500, 1000] },
        )
        .toEqual([]);
      await page.close();
    });
  }
}
