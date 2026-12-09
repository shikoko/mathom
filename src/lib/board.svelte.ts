import { WIDGETS, checkBoard, fits, spotFor, type Cells, type Widget, type WidgetKind } from "./widgets";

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
    this.save();
    return true;
  }

  remove(kind: WidgetKind) {
    if (kind === "house") return;
    this.widgets = this.others(kind);
    this.save();
  }

  reset() {
    this.widgets = checkBoard(null);
    localStorage.removeItem(KEY);
  }

  private save() {
    localStorage.setItem(KEY, JSON.stringify(this.widgets));
  }
}

export const board = new Board();

export const widgetName = (kind: WidgetKind) => WIDGETS[kind].name;
