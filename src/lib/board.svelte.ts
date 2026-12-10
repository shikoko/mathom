import { WIDGETS, checkBoard, fits, spotFor, type Cells, type Way, type Widget, type WidgetKind } from "./widgets";

const KEY = "mathom.home-board";

function load(): Widget[] {
  try {
    return checkBoard(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    return checkBoard(null);
  }
}

/** The widgets on Home and where they sit, kept on this computer. */
class Board {
  widgets = $state<Widget[]>(load());
  /** Widgets can be moved, resized, added and taken away while this is on. */
  arranging = $state(false);
  /** The widget most recently added, so it can say hello. */
  added = $state<WidgetKind | null>(null);
  /**
   * When room was made for the last widget added: what that did, said while
   * arranging, and the board before it, for Undo. Any other change ends it.
   */
  madeRoom = $state<{ way: Way; before: Widget[] } | null>(null);

  has(kind: WidgetKind): boolean {
    return this.widgets.some((w) => w.kind === kind);
  }

  others(kind: WidgetKind): Widget[] {
    return this.widgets.filter((w) => w.kind !== kind);
  }

  /** Puts a widget on `cells` if they're free. */
  place(kind: WidgetKind, cells: Cells): boolean {
    const widget = this.widgets.find((w) => w.kind === kind);
    if (!widget || !fits(cells, this.others(kind))) return false;
    Object.assign(widget, cells);
    this.madeRoom = null;
    this.save();
    return true;
  }

  /** Adds a widget at `cells`, or the first spot it fits. False when there's no room. */
  add(kind: WidgetKind, cells?: Cells): boolean {
    if (this.has(kind)) return false;
    const spot = cells && fits(cells, this.widgets) ? cells : spotFor(kind, this.widgets);
    if (!spot) return false;
    this.widgets.push({ kind, ...spot });
    this.added = kind;
    this.madeRoom = null;
    this.save();
    return true;
  }

  /** Adds a widget the way room was made for it, keeping the board as it was for Undo. */
  makeRoom(way: Way) {
    const before = this.widgets.map((w) => ({ ...w }));
    this.widgets = way.widgets.map((w) => ({ ...w }));
    this.added = way.kind;
    this.madeRoom = { way, before };
    this.save();
  }

  /** Puts the board back as it was before room was made. */
  undoRoom() {
    if (!this.madeRoom) return;
    this.widgets = this.madeRoom.before;
    this.madeRoom = null;
    this.save();
  }

  remove(kind: WidgetKind) {
    if (kind === "house") return;
    this.widgets = this.others(kind);
    this.madeRoom = null;
    this.save();
  }

  reset() {
    this.madeRoom = null;
    this.widgets = checkBoard(null);
    localStorage.removeItem(KEY);
  }

  private save() {
    localStorage.setItem(KEY, JSON.stringify(this.widgets));
  }
}

export const board = new Board();

export const widgetName = (kind: WidgetKind) => WIDGETS[kind].name;

const called = (kind: WidgetKind) => (kind === "house" ? "the house" : WIDGETS[kind].name);
const listed = (names: string[]) =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

/**
 * What making room did to the other widgets (or will do, before it's
 * done), in a sentence or two.
 */
export function sayWay(way: Way, done = true): string {
  const said: string[] = [];
  if (way.shrunk.length) {
    const names = listed(way.shrunk.map(called));
    const verb = done ? "got" : way.shrunk.length > 1 ? "get" : "gets";
    said.push(`${names.charAt(0).toUpperCase()}${names.slice(1)} ${verb} smaller.`);
  }
  if (way.removed.length) {
    const verb = done ? "went" : way.removed.length > 1 ? "go" : "goes";
    said.push(`${listed(way.removed.map(called))} ${verb} back to the gallery.`);
  }
  return said.join(" ");
}
