// Moving places in the list by dragging them into another. Pointer events,
// not HTML drag and drop: the app's window takes that for dropping files.
import { api, type Place, type Point } from "./api";
import { app } from "./app.svelte";
import { fitsIn } from "./placeKinds";

export interface PlaceDrag {
  place: Place;
  /** Where the pointer is, and where on the row it picked it up. */
  x: number;
  y: number;
  dx: number;
  dy: number;
  /** Past a few pixels it's a drag, not a click. */
  started: boolean;
  /** What it's over that it would go into, or else the first thing it's over. */
  over: Place | null;
  ok: boolean;
  /** Over a drawn room or zone on the plan: the spot there, for furniture to stand on. */
  pin: Point | null;
}

export class PlaceMover {
  drag = $state<PlaceDrag | null>(null);
  /** The place just added or moved, lit for a moment so you can see where it went. */
  lit = $state<string | null>(null);

  /** Moved something by dragging it, at least once: the tip about it can go. */
  onmoved: (() => void) | null = null;

  constructor(
    private byId: () => Map<string, Place>,
    private inside: (id: string) => string[],
  ) {}

  /** Whether `place` can go into `target`. */
  canGo(place: Place, target: Place): boolean {
    return fitsIn(place.kind, target.kind) && !this.inside(place.id).includes(target.id);
  }

  light(id: string) {
    this.lit = id;
    setTimeout(() => {
      if (this.lit === id) this.lit = null;
    }, 1600);
  }

  begin = (event: PointerEvent, place: Place, row: Element) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const box = row.getBoundingClientRect();
    this.drag = {
      place,
      x: event.clientX,
      y: event.clientY,
      dx: event.clientX - box.left,
      dy: event.clientY - box.top,
      started: false,
      over: null,
      ok: false,
      pin: null,
    };
  };

  /**
   * Follows the pointer. Places to drop on carry data-drop="<id>"; the
   * innermost one under the pointer that can take it wins, so a box goes
   * into the shelf it's over and furniture into the shelf's room.
   */
  move = (event: PointerEvent) => {
    const d = this.drag;
    if (!d) return;
    if (!d.started && Math.hypot(event.clientX - d.x, event.clientY - d.y) < 4) return;
    d.started = true;
    d.x = event.clientX;
    d.y = event.clientY;
    const byId = this.byId();
    let first: Place | null = null;
    let over: Place | null = null;
    let pin: Point | null = null;
    for (const el of document.elementsFromPoint(d.x, d.y)) {
      const target = byId.get(el.getAttribute("data-drop") ?? "");
      if (!target) continue;
      first ??= target;
      if (this.canGo(d.place, target)) {
        over = target;
        const plan = el.hasAttribute("data-pinnable") ? el.closest("svg") : null;
        if (plan && d.place.kind === "furniture") pin = planPoint(plan, d.x, d.y);
        break;
      }
    }
    d.over = over ?? first;
    d.ok = !!over;
    d.pin = pin;
  };

  end = () => {
    const d = this.drag;
    this.drag = null;
    if (!d?.started || !d.over || !d.ok) return;
    void this.moveInto(d.place, d.over, d.pin);
    this.onmoved?.();
  };

  cancel = () => {
    this.drag = null;
  };

  /** Puts `place` inside `target`, standing at `pin` on the plan if it's furniture dropped there. */
  async moveInto(place: Place, target: Place, pin: Point | null = null) {
    const moving = target.id !== place.parentId;
    if (!moving && !pin) return;
    try {
      if (moving) await api.updatePlace(place.id, { parentId: target.id });
      if (pin) await api.setPlan(place.id, { pin });
      if (moving) app.toast(`Moved ${place.name} into ${target.name}.`);
      this.light(place.id);
      app.changed();
    } catch (error) {
      app.fail(error);
    }
  }
}

/** Where a point on the screen is on a plan drawn in plan units. */
function planPoint(svg: SVGSVGElement, x: number, y: number): Point | null {
  const matrix = svg.getScreenCTM();
  if (!matrix) return null;
  const p = new DOMPoint(x, y).matrixTransform(matrix.inverse());
  return { x: Math.round(p.x), y: Math.round(p.y) };
}
