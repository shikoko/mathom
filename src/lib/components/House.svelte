<script lang="ts" module>
  import type { Pin } from "../plan";

  export interface HousePin extends Pin {
    /** Lit up: it holds something the screen is about. */
    on?: boolean;
    /** Shown next to the pin when its room is in focus or selected. */
    name?: string;
    /** Makes the name a link. */
    href?: string;
  }
</script>

<script lang="ts">
  // The house: rooms as dotted floor tiles, raised and lit in the accent when selected
  // or matched, with pins where furniture stands. Tapping a room can slide
  // the camera onto it; in editing mode the house lies flat into a plan
  // where rooms and furniture can be dragged around.
  import { untrack, type Snippet } from "svelte";
  import { cubicInOut, cubicOut } from "svelte/easing";
  import { Tween } from "svelte/motion";
  import type { Point, Rect } from "../api";
  import { app } from "../app.svelte";
  import { roomHue } from "../colours";
  import { nameList } from "../format";
  import {
    SNAP,
    TILT_RANGE,
    atLeast,
    bounds,
    cameraBox,
    clampToRoom,
    contains,
    cornersOf,
    facingWalls,
    focusArea,
    footprint,
    frame,
    grow,
    guidesFor,
    magnet,
    moveRect,
    movingEdges,
    nameSpot,
    overlapping,
    points,
    projector,
    resizeRect,
    snap,
    type Footprint,
    type Guide,
    type Handle,
    type Orbit,
    union,
    type RoomShape,
  } from "../plan";
  import {
    addCorner,
    insetPolygon,
    inside,
    isSimple,
    middleOf,
    moveCorner,
    moveCornerSquare,
    moveWallAt,
    nearestWall,
    outwardNormals,
    rectCorners,
    removeCorner,
    translate,
    withoutFolds,
  } from "../shape";

  interface Props {
    rooms: RoomShape[];
    /** Rooms to raise and colour. */
    raised?: string[];
    pins?: HousePin[];
    /** Which room names to show; with `onpick` they become buttons. */
    labels?: "all" | "raised" | "none";
    /** The room the camera moves in on. */
    focus?: string | null;
    onpick?: (roomId: string) => void;
    /** Makes the furniture names in the room in focus buttons. */
    onpinpick?: (pinId: string) => void;
    /** The flat floor-plan editor. */
    editing?: boolean;
    /** The room being edited. */
    selected?: string | null;
    onselect?: (roomId: string | null) => void;
    /** A room moved or reshaped: its box, and its corners when it isn't a rectangle. */
    onmove?: (roomId: string, rect: Rect, outline: Point[] | null) => void;
    onpinmove?: (pinId: string, point: Point) => void;
    /** In the editor, where the next room will go, drawn as a faint tile. */
    spare?: Rect | null;
    /** Lights the spare tile up, as a room about to land there. */
    spareLit?: boolean;
    /** What sits on the spare tile, given its size on screen. */
    spareTile?: Snippet<[{ width: number; height: number }]>;
    /** The corner picked on the selected room, for the arrow keys and Delete. */
    pickedCorner?: number | null;
  }

  let {
    rooms,
    raised = [],
    pins = [],
    labels = "none",
    focus = null,
    onpick,
    onpinpick,
    editing = false,
    selected = null,
    onselect,
    onmove,
    onpinmove,
    spare = null,
    spareLit = false,
    spareTile,
    pickedCorner = $bindable(null),
  }: Props = $props();

  const LIFT = 20;
  const THICK = 6;
  const INSET = 4;
  /** Let go this many pixels short of another room's edge, a room is pulled onto it. */
  const MAGNET = 6;
  const PAD = 24;
  const EMPTY: Rect = { x: 0, y: 0, w: 620, h: 400 };
  const uid = Math.random().toString(36).slice(2, 8);

  let width = $state(0);
  let height = $state(0);
  let svg = $state<SVGSVGElement>();

  /** A corner, or a wall (from corner `wall` to the next), grabbed to reshape a room. */
  type Grip = { corner: number } | { wall: number };

  interface RoomDrag {
    kind: "room";
    id: string;
    /**
     * Moving the whole room (null), or resizing a rectangle the usual way:
     * both go through the grid, the magnet and the guides.
     */
    handle: Handle | null;
    /** Otherwise a corner or wall being dragged, which reshapes the room. */
    grip: Grip | null;
    /** A corner dragged with its walls kept square. */
    square: boolean;
    from: Rect;
    /** Where the room is drawn: right under the pointer, off the grid. */
    rect: Rect;
    fromCorners: Point[];
    /** Its corners as drawn, for a reshape, and where the wall being dragged is among them. */
    corners: Point[];
    wall: number | null;
    start: Point;
    dx: number;
    dy: number;
    moved: boolean;
    /** The rooms it would overlap if dropped now. */
    blocked: RoomShape[];
    /** Its walls would cross each other if dropped now. */
    crossed: boolean;
    /** How far the magnet would shift it on each axis, if at all, when let go. */
    pull: { dx: number | null; dy: number | null };
  }
  type Drag = RoomDrag | { kind: "pin"; id: string; room: Footprint; from: Point; point: Point; start: Point; moved: boolean };
  let drag = $state<Drag | null>(null);
  // Picking another room, or leaving the editor, lets go of the corner.
  $effect(() => {
    void editing;
    void selected;
    pickedCorner = null;
  });

  // A dropped room eases onto the grid, or back to where it was if it
  // would have overlapped another one.
  let settling = $state<{ id: string; from: Point[]; to: Point[]; resize: boolean } | null>(null);
  const ease = new Tween(1, { easing: cubicOut });
  let settles = 0;
  const easedCorners = (id: string) =>
    settling?.id === id && settling.from.length === settling.to.length
      ? settling.from.map((p, i) => ({
          x: p.x + (settling!.to[i].x - p.x) * ease.current,
          y: p.y + (settling!.to[i].y - p.y) * ease.current,
        }))
      : null;

  function settle(id: string, from: Point[], to: Point[], resize: boolean, duration: number) {
    const ticket = ++settles;
    settling = { id, from, to, resize };
    ease.set(0, { duration: 0 });
    ease.set(1, { duration }).then(() => {
      if (ticket === settles) settling = null;
    });
  }

  // The camera looks at an area of the plan; moving between areas, or between
  // the house and the flat plan, is one tween, so every frame lines up.
  // A home of one small room isn't blown up to fill the stage.
  // The spot for the next room is part of the plan while it's being edited.
  const sparing = $derived(editing && spare ? spare : null);
  const whole = $derived(
    atLeast(bounds(sparing ? [...rooms, { id: "", name: "", rect: sparing }] : rooms) ?? EMPTY, 480, 320),
  );
  // While editing, the camera holds still as rooms move and resize, and
  // only pulls back when one goes past the edge of the view.
  let editArea = $state<Rect | null>(null);
  $effect(() => {
    if (!editing) {
      editArea = null;
      return;
    }
    const want = grow(whole, 60);
    const held = untrack(() => editArea);
    editArea = !held ? want : contains(held, grow(whole, 16)) ? held : union(held, want);
  });
  const area = $derived.by(() => {
    if (editing) return editArea ?? grow(whole, 60);
    const room = focus ? rooms.find((r) => r.id === focus) : undefined;
    return room ? focusArea(room.rect, whole) : whole;
  });
  const shot = () => ({ flat: editing ? 1 : 0, ...area });
  // It starts on the whole house, so a room in focus is flown to. Rooms
  // that arrive after an empty start are shown at once.
  const camera = new Tween(untrack(() => ({ flat: editing ? 1 : 0, ...whole })), {
    duration: 650,
    easing: cubicInOut,
  });
  let empty = untrack(() => rooms.length === 0);
  $effect(() => {
    const next = shot();
    const jump = empty;
    empty = rooms.length === 0;
    if (jump) camera.set(next, { duration: 0 });
    else camera.target = next;
  });

  const view = $derived(projector(camera.current.flat, app.orbit.current));
  const box = $derived(frame(cameraBox(camera.current, view, LIFT, THICK), { w: width, h: height }, PAD));
  /** Plan-space units per screen pixel, for things that keep their size. */
  const unit = $derived(box.w / Math.max(width, 1));
  const settled = $derived(editing && camera.current.flat > 0.995);

  /** Rooms as drawn, with their corners: under the pointer while dragged, easing while they settle. */
  const shown = $derived(
    rooms.map((room) => {
      const at = (corners: Point[]) => ({ ...room, ...footprint(corners), corners });
      if (drag?.kind === "room" && drag.id === room.id) return at(drawnCorners(drag));
      const easing = easedCorners(room.id);
      return easing ? at(easing) : { ...room, corners: cornersOf(room) };
    }),
  );
  const isUp = (id: string) => !editing && raised.includes(id);

  // Raised rooms rise and settle over a short tween of their own, so the
  // tiles and their names move together.
  let wasUp = $state<string[]>([]);
  let nowUp = $state<string[]>(untrack(() => (editing ? [] : [...raised])));
  const rise = new Tween(1, { duration: 300, easing: cubicOut });
  $effect(() => {
    const next = editing ? [] : [...raised];
    untrack(() => {
      if (next.length === nowUp.length && next.every((id) => nowUp.includes(id))) return;
      wasUp = nowUp;
      nowUp = next;
      rise.set(0, { duration: 0 });
      rise.target = 1;
    });
  });
  function lift(id: string) {
    const from = wasUp.includes(id) ? 1 : 0;
    const to = nowUp.includes(id) ? 1 : 0;
    return (from + (to - from) * rise.current) * LIFT;
  }
  const ordered = $derived(
    [...shown].sort(
      (a, b) =>
        Number(isUp(a.id)) - Number(isUp(b.id)) ||
        Number(editing && a.id === selected) - Number(editing && b.id === selected) ||
        view.depth(a.rect) - view.depth(b.rect),
    ),
  );

  /** Pins follow a room that's being dragged, and stay inside one being resized. */
  const placedPins = $derived(
    pins.map((pin) => {
      if (drag?.kind === "pin" && drag.id === pin.id) return { ...pin, ...drag.point };
      if (drag?.kind === "room" && drag.id === pin.roomId) {
        if (drag.handle || drag.grip) return { ...pin, ...clampToRoom(pin, footprint(drawnCorners(drag))) };
        return { ...pin, x: pin.x + drag.rect.x - drag.from.x, y: pin.y + drag.rect.y - drag.from.y };
      }
      // The room's furniture already has its final spot; it eases in with the room.
      const easing = easedCorners(pin.roomId);
      if (easing && settling) {
        if (settling.resize) return { ...pin, ...clampToRoom(pin, footprint(easing)) };
        return { ...pin, x: pin.x + easing[0].x - settling.to[0].x, y: pin.y + easing[0].y - settling.to[0].y };
      }
      return pin;
    }),
  );

  /** The floor as drawn: a little in from the walls, so rooms side by side show a gap. */
  function floorOf(room: { rect: Rect; outline?: Point[] | null }): Point[] {
    if (!room.outline) {
      const { x, y, w, h } = room.rect;
      return rectCorners({ x: x + INSET, y: y + INSET, w: Math.max(w - 2 * INSET, 1), h: Math.max(h - 2 * INSET, 1) });
    }
    return insetPolygon(room.outline, INSET);
  }

  function tile(room: { rect: Rect; outline?: Point[] | null }) {
    const floor = floorOf(room);
    const ss = Math.sin(view.spin);
    const cs = Math.cos(view.spin);
    const ct = Math.cos(view.tilt);
    const box = room.outline ? null : { x: floor[0].x, y: floor[0].y, w: floor[2].x - floor[0].x, h: floor[2].y - floor[0].y };
    return {
      box,
      floor: floor.map((p) => `${p.x},${p.y}`).join(" "),
      shadow: points(
        floor.map((p) => [p.x, p.y, 0]),
        view,
      ),
      // The sides of the slab facing the camera, furthest first.
      sides: facingWalls(floor, view)
        .map(({ wall, shaded }) => {
          const p = floor[wall];
          const q = floor[(wall + 1) % floor.length];
          const depth = ct * (((p.x + q.x) / 2) * ss + ((p.y + q.y) / 2) * cs);
          const at = points(
            [
              [p.x, p.y, 0],
              [q.x, q.y, 0],
              [q.x, q.y, -THICK],
              [p.x, p.y, -THICK],
            ],
            view,
          );
          return { key: wall, shaded, depth, points: at };
        })
        .sort((a, b) => a.depth - b.depth),
    };
  }

  /** Plan point to pixels on the stage. */
  function screen(x: number, y: number, z = 0) {
    const [sx, sy] = view.project(x, y, z);
    return { left: ((sx - box.x) / box.w) * width, top: ((sy - box.y) / box.h) * height };
  }

  /** The middle of a room: of its rectangle, or the roomiest spot inside its outline. */
  function middle(room: RoomShape): Point {
    if (room.outline) return middleOf(room.outline);
    return { x: room.rect.x + room.rect.w / 2, y: room.rect.y + room.rect.h / 2 };
  }

  function labelAt(room: RoomShape) {
    const at = middle(room);
    return screen(at.x, at.y, lift(room.id) + 10);
  }

  /** How wide each room's name is drawn, so the editor can find it a spot. */
  let nameWidths = $state<Record<string, number>>({});

  /**
   * Where a room's name goes. In the flat editor it keeps clear of the resize
   * handles: turned along a narrow room, to one side of a long one, or, for
   * the selected room when nothing else fits, above it.
   */
  function nameAt(room: RoomShape, blocked: boolean) {
    if (!settled || blocked) return { ...labelAt(room), turned: false };
    const width = nameWidths[room.id] ?? room.name.length * 7 + 16;
    const floor = floorOf(room);
    if (!room.outline) {
      const [corner, far] = [screen(floor[0].x, floor[0].y), screen(floor[2].x, floor[2].y)];
      const spot = nameSpot({ w: far.left - corner.left, h: far.top - corner.top }, { w: width, h: 24 });
      if (spot.above && room.id !== selected) return { ...labelAt(room), turned: false };
      return { left: corner.left + spot.x, top: corner.top + spot.y, turned: spot.turned };
    }
    // Any other shape: its roomiest spot, level or turned, clear of the
    // corner and wall handles; else above the selected room.
    const at = middleOf(floor);
    const grip = 14 * unit;
    const handles = floor.flatMap((p, i) => {
      const q = floor[(i + 1) % floor.length];
      return [p, { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }];
    });
    const fits = (turned: boolean) => {
      const hw = ((turned ? 24 : width) / 2) * unit;
      const hh = ((turned ? width : 24) / 2) * unit;
      const box = [
        { x: at.x - hw, y: at.y - hh },
        { x: at.x + hw, y: at.y - hh },
        { x: at.x + hw, y: at.y + hh },
        { x: at.x - hw, y: at.y + hh },
      ];
      if (!box.every((p) => inside(floor, p))) return false;
      if (floor.some((p) => Math.abs(p.x - at.x) < hw && Math.abs(p.y - at.y) < hh)) return false;
      return handles.every((p) => Math.abs(p.x - at.x) >= hw + grip || Math.abs(p.y - at.y) >= hh + grip);
    };
    for (const turned of [false, true]) if (fits(turned)) return { ...screen(at.x, at.y), turned };
    if (room.id === selected) {
      const top = screen(room.rect.x + room.rect.w / 2, room.rect.y + INSET);
      return { left: top.left, top: top.top - 14 - 2 - 12, turned: false };
    }
    return { ...screen(at.x, at.y), turned: false };
  }

  const visibleLabels = $derived(
    editing || labels === "all" ? shown : labels === "raised" ? shown.filter((r) => raised.includes(r.id)) : [],
  );

  /** Furniture names shown beside their pins. */
  const pinLabels = $derived(
    placedPins.filter((pin) => pin.name && pin.roomId === (editing ? selected : focus)),
  );

  // Outside the editor, dragging turns the house round (sideways) and tips
  // it towards you or away (up and down). A tap still picks a room.
  let turning = $state<{ x: number; y: number; from: Orbit; moved: boolean } | null>(null);
  let turned = false;

  function startTurn(event: PointerEvent) {
    if (event.button !== 0 || !svg) return;
    turning = { x: event.clientX, y: event.clientY, from: { ...app.orbit.current }, moved: false };
  }

  function turn(event: PointerEvent) {
    if (!turning) return;
    // Let go outside the house before it started turning.
    if (event.buttons === 0) return endTurn();
    const dx = event.clientX - turning.x;
    const dy = event.clientY - turning.y;
    if (!turning.moved && Math.hypot(dx, dy) < 4) return;
    // Hold on to the pointer only once it really drags: captured from the
    // start, a tap's click would land on the drawing instead of the room.
    if (!turning.moved) svg?.setPointerCapture(event.pointerId);
    turning.moved = true;
    const [low, high] = TILT_RANGE;
    const tilt = Math.min(Math.max(turning.from.tilt - dy * 0.3, low), high);
    void app.orbit.set({ spin: turning.from.spin - dx * 0.4, tilt }, { duration: 0 });
  }

  function endTurn() {
    turned = !!turning?.moved;
    turning = null;
  }

  function pick(event: MouseEvent) {
    // The click that ends a turn isn't a tap on a room.
    if (turned) {
      turned = false;
      return;
    }
    if (editing) return;
    const id = (event.target as Element).closest("[data-room]")?.getAttribute("data-room");
    if (id && onpick) onpick(id);
  }

  // Editing: dragging rooms, their corners and edges, and furniture.

  function toPlan(event: PointerEvent): Point {
    const matrix = svg?.getScreenCTM();
    if (!matrix) return { x: 0, y: 0 };
    const at = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    return view.unproject(at.x, at.y, 0);
  }

  function grab(event: PointerEvent) {
    if (!editing) return startTurn(event);
    if (event.button !== 0 || !svg) return;
    const target = event.target as Element;
    const start = toPlan(event);
    const pinId = target.closest("[data-pin]")?.getAttribute("data-pin");
    const pin = pinId ? placedPins.find((p) => p.id === pinId) : undefined;
    const roomId = target.closest("[data-room]")?.getAttribute("data-room");
    const room = rooms.find((r) => r.id === (pin?.roomId ?? roomId));
    if (pin && room) {
      drag = { kind: "pin", id: pin.id, room, from: pin, point: pin, start, moved: false };
    } else if (room) {
      drag = roomDrag(room, null, null, false, start);
    } else {
      onselect?.(null);
      return;
    }
    if (room.id !== selected) onselect?.(room.id);
    pickedCorner = null;
    svg.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  /** On a rectangle, the walls and corners in the order rectCorners gives them. */
  const RECT_WALLS: Handle[] = ["n", "e", "s", "w"];
  const RECT_CORNERS: Handle[] = ["nw", "ne", "se", "sw"];

  function roomDrag(room: RoomShape, handle: Handle | null, grip: Grip | null, square: boolean, start: Point): RoomDrag {
    settling = null;
    const corners = cornersOf(room);
    return {
      kind: "room",
      id: room.id,
      handle,
      grip,
      square,
      from: room.rect,
      rect: room.rect,
      fromCorners: corners,
      corners,
      wall: grip && "wall" in grip ? grip.wall : null,
      start,
      dx: 0,
      dy: 0,
      moved: false,
      blocked: [],
      crossed: false,
      pull: { dx: null, dy: null },
    };
  }

  /** The room dragged by (dx, dy), on the grid, or off it with a step of 0. */
  const dragged = (d: RoomDrag, dx: number, dy: number, step?: number) =>
    d.handle ? resizeRect(d.from, d.handle, dx, dy, step) : moveRect(d.from, dx, dy, step);

  /** Where a dragged room lands: on the grid, or on the edge the magnet pulls it to. */
  function landing(d: RoomDrag): Rect {
    const grid = dragged(d, d.dx, d.dy);
    if (d.pull.dx === null && d.pull.dy === null) return grid;
    const pulled = dragged(d, d.dx + (d.pull.dx ?? 0), d.dy + (d.pull.dy ?? 0), 0);
    const x = d.pull.dx !== null ? pulled : grid;
    const y = d.pull.dy !== null ? pulled : grid;
    return { x: x.x, w: x.w, y: y.y, h: y.h };
  }

  /**
   * A reshape: the corners with the grip moved by (dx, dy), with `fit`
   * putting the moved part in place, and where the dragged wall ends up.
   */
  function reshaped(d: RoomDrag, dx: number, dy: number, fit: (p: Point) => Point): { corners: Point[]; wall: number | null } {
    const from = d.fromCorners;
    const grip = d.grip!;
    if ("corner" in grip) {
      const at = from[grip.corner];
      const to = fit({ x: at.x + dx, y: at.y + dy });
      const corners = d.square ? moveCornerSquare(from, grip.corner, to.x - at.x, to.y - at.y) : moveCorner(from, grip.corner, to);
      return { corners, wall: null };
    }
    const n = outwardNormals(from)[grip.wall];
    const by = dx * n.x + dy * n.y;
    const a = from[grip.wall];
    // A wall square to the plan lands on the grid; a slanted one moves in grid steps.
    if (Math.abs(n.x) < 1e-9) return moveWallAt(from, grip.wall, fit({ x: 0, y: a.y + by * n.y }).y * n.y - a.y * n.y);
    if (Math.abs(n.y) < 1e-9) return moveWallAt(from, grip.wall, fit({ x: a.x + by * n.x, y: 0 }).x * n.x - a.x * n.x);
    return moveWallAt(from, grip.wall, fit === same ? by : snap(by));
  }
  const same = (p: Point) => p;

  /**
   * Where a dragged corner lands: on another room's corner or wall when it's
   * let go just short of one, so slanted walls can meet; otherwise on the grid.
   */
  function cornerLanding(d: RoomDrag, p: Point): Point {
    const reach = MAGNET * unit;
    let best: { at: Point; distance: number } | null = null;
    for (const room of rooms) {
      if (room.id === d.id) continue;
      for (const c of cornersOf(room)) {
        const distance = Math.hypot(c.x - p.x, c.y - p.y);
        if (distance <= reach && (!best || distance < best.distance)) best = { at: c, distance };
      }
    }
    if (best) return best.at;
    for (const room of rooms) {
      if (room.id === d.id) continue;
      const wall = nearestWall(cornersOf(room), p);
      if (wall.distance <= reach && (!best || wall.distance < best.distance)) best = wall;
    }
    return best ? best.at : { x: snap(p.x), y: snap(p.y) };
  }

  /** Where a dragged room's corners are drawn: right under the pointer. */
  function drawnCorners(d: RoomDrag): Point[] {
    if (d.grip) return d.corners;
    if (d.handle) return rectCorners(d.rect);
    return translate(d.fromCorners, d.rect.x - d.from.x, d.rect.y - d.from.y);
  }

  /** Where they land when let go. */
  function landingCorners(d: RoomDrag): Point[] {
    if (d.grip) return withoutFolds(reshaped(d, d.dx, d.dy, (p) => cornerLanding(d, p)).corners);
    const r = landing(d);
    return d.handle ? rectCorners(r) : translate(d.fromCorners, r.x - d.from.x, r.y - d.from.y);
  }

  function grabHandle(event: PointerEvent, grip: Grip) {
    const room = rooms.find((r) => r.id === selected);
    if (!room || event.button !== 0 || !svg) return;
    event.stopPropagation();
    // A rectangle's walls, and its corners with Shift, resize it as before,
    // through the guides and the magnet.
    const plain = !room.outline;
    const handle = !plain ? null : "wall" in grip ? RECT_WALLS[grip.wall] : event.shiftKey ? RECT_CORNERS[grip.corner] : null;
    drag = handle
      ? roomDrag(room, handle, null, false, toPlan(event))
      : roomDrag(room, null, grip, event.shiftKey, toPlan(event));
    pickedCorner = "corner" in grip ? grip.corner : null;
    svg.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function pull(event: PointerEvent) {
    if (turning) return turn(event);
    if (!drag) return;
    const at = toPlan(event);
    const dx = at.x - drag.start.x;
    const dy = at.y - drag.start.y;
    if (!drag.moved && Math.hypot(dx, dy) / unit < 3) return;
    drag.moved = true;
    if (drag.kind === "room") {
      drag.dx = dx;
      drag.dy = dy;
      if (drag.grip) {
        const { corners, wall } = reshaped(drag, dx, dy, same);
        drag.corners = corners;
        drag.wall = wall;
      } else {
        drag.rect = dragged(drag, dx, dy, 0);
        drag.pull = magnet(drag.rect, dragged(drag, dx, dy), rooms, drag.id, MAGNET * unit, movingEdges(drag.handle));
      }
      const lands = landingCorners(drag);
      drag.crossed = !isSimple(lands);
      drag.blocked = drag.crossed ? [] : overlapping(footprint(lands), rooms, drag.id);
    } else {
      drag.point = clampToRoom({ x: drag.from.x + dx, y: drag.from.y + dy }, drag.room);
    }
  }

  /** Saves a room's new corners, as a rectangle when they make one. */
  function save(id: string, corners: Point[]) {
    const { rect, outline } = footprint(corners);
    onmove?.(id, rect, outline);
  }

  const unchanged = (a: Point[], b: Point[]) =>
    a.length === b.length && a.every((p, i) => Math.abs(p.x - b[i].x) < 1e-9 && Math.abs(p.y - b[i].y) < 1e-9);

  function drop() {
    if (turning) return endTurn();
    const done = drag;
    drag = null;
    if (!done?.moved) return;
    if (done.kind === "room") {
      const reshape = !!done.handle || !!done.grip;
      if (done.blocked.length > 0 || done.crossed) {
        settle(done.id, drawnCorners(done), done.fromCorners, reshape, 320);
        return;
      }
      const lands = landingCorners(done);
      settle(done.id, drawnCorners(done), lands, reshape, 160);
      if (!unchanged(lands, done.fromCorners)) save(done.id, lands);
    } else {
      onpinmove?.(done.id, done.point);
    }
  }

  /** A room reshaped from the keyboard, if its walls don't cross and it doesn't overlap another. */
  function reshape(room: RoomShape, to: Point[]): boolean {
    const corners = withoutFolds(to);
    if (!isSimple(corners) || overlapping(footprint(corners), rooms, room.id).length > 0) return false;
    save(room.id, corners);
    return true;
  }

  const ARROWS: Record<string, [number, number]> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
  };

  /**
   * Arrow keys move the selected room; with Shift they resize a rectangle.
   * With a corner picked, they move the corner (with Shift, its walls too).
   */
  function nudge(event: KeyboardEvent) {
    const arrow = ARROWS[event.key];
    if (!editing || !selected || !arrow || drag || event.defaultPrevented) return;
    const target = event.target as HTMLElement;
    if (target.closest("input, textarea, select, [contenteditable]")) return;
    const room = rooms.find((r) => r.id === selected);
    if (!room) return;
    event.preventDefault();
    const [dx, dy] = [arrow[0] * SNAP, arrow[1] * SNAP];
    const corners = cornersOf(room);
    if (pickedCorner !== null && pickedCorner < corners.length) {
      const at = corners[pickedCorner];
      reshape(
        room,
        event.shiftKey
          ? moveCornerSquare(corners, pickedCorner, dx, dy)
          : moveCorner(corners, pickedCorner, { x: at.x + dx, y: at.y + dy }),
      );
    } else if (event.shiftKey && !room.outline) {
      reshape(room, rectCorners(resizeRect(room.rect, "se", dx, dy)));
    } else if (!event.shiftKey) {
      reshape(room, translate(corners, moveRect(room.rect, dx, dy).x - room.rect.x, moveRect(room.rect, dx, dy).y - room.rect.y));
    }
  }

  /** Delete takes the picked corner away, and Escape lets go of it, before Home hears either. */
  function cornerKeys(event: KeyboardEvent) {
    if (!editing || pickedCorner === null || drag) return;
    const target = event.target as HTMLElement;
    if (target.closest("input, textarea, select, [contenteditable]")) return;
    const room = rooms.find((r) => r.id === selected);
    if (!room) return;
    if (event.key === "Escape") {
      event.preventDefault();
      pickedCorner = null;
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      const corners = cornersOf(room);
      if (corners.length > 3 && reshape(room, removeCorner(corners, pickedCorner))) pickedCorner = null;
    }
  }

  /** Double-clicking a wall of the selected room puts a corner there, to drag out. */
  function addCornerAt(event: MouseEvent) {
    const room = rooms.find((r) => r.id === selected);
    if (!room || !svg) return false;
    const matrix = svg.getScreenCTM();
    if (!matrix) return false;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    const at = view.unproject(point.x, point.y, 0);
    const corners = cornersOf(room);
    const wall = nearestWall(corners, at);
    if (wall.distance > INSET + 14 * unit) return false;
    splitWall(room, wall.index, wall.at);
    return true;
  }

  function splitWall(room: RoomShape, index: number, at: Point) {
    const corners = cornersOf(room);
    const a = corners[index];
    const b = corners[(index + 1) % corners.length];
    // On a wall square to the plan, the new corner goes on the grid.
    const spot = a.x === b.x ? { x: a.x, y: snap(at.y) } : a.y === b.y ? { x: snap(at.x), y: a.y } : at;
    if (Math.hypot(spot.x - a.x, spot.y - a.y) < 1 || Math.hypot(spot.x - b.x, spot.y - b.y) < 1) return;
    save(room.id, addCorner(corners, index, spot));
    pickedCorner = index + 1;
  }

  /** The selected room's corner and wall handles, on the floor as drawn, once the plan lies flat. */
  const handles = $derived.by(() => {
    const room = settled ? shown.find((r) => r.id === selected) : undefined;
    if (!room) return null;
    const floor = floorOf({ rect: room.rect, outline: room.outline ?? null });
    const corners = floor.map((p, i) => {
      const prev = floor[(i - 1 + floor.length) % floor.length];
      const next = floor[(i + 1) % floor.length];
      const angle = (q: Point) => (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI;
      return { index: i, at: screen(p.x, p.y), arms: [angle(prev), angle(next)] };
    });
    const walls = floor.flatMap((p, i) => {
      const q = floor[(i + 1) % floor.length];
      // A short wall is handled by its corners.
      if (Math.hypot(q.x - p.x, q.y - p.y) / unit < 44) return [];
      const angle = (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI;
      // The pointer shows which way the wall moves: square to it, to the nearest of four.
      const across = ((((angle + 90) % 180) + 180) % 180) / 45;
      const cursor = ["ew-resize", "nwse-resize", "ns-resize", "nesw-resize"][Math.round(across) % 4];
      return [{ index: i, at: screen((p.x + q.x) / 2, (p.y + q.y) / 2), angle, cursor }];
    });
    return { room, corners, walls };
  });

  /** Whether a handle is the one being dragged or picked. */
  function active(kind: "corner" | "wall", index: number) {
    if (kind === "corner" && pickedCorner === index && !(drag?.kind === "room" && drag.moved && !drag.grip && !drag.handle)) return true;
    if (drag?.kind !== "room") return false;
    if (drag.grip) return "corner" in drag.grip ? kind === "corner" && drag.grip.corner === index : kind === "wall" && drag.wall === index;
    if (!drag.handle) return false;
    return kind === "wall" ? RECT_WALLS[index] === drag.handle : RECT_CORNERS[index] === drag.handle;
  }

  /** The spare tile on screen, once the plan lies flat. */
  const spareBox = $derived.by(() => {
    if (!sparing || !settled) return null;
    const floor = floorOf({ rect: sparing });
    const at = screen(floor[0].x, floor[0].y);
    return { left: at.left, top: at.top, width: (floor[2].x - floor[0].x) / unit, height: (floor[2].y - floor[0].y) / unit };
  });

  /** While a room is dragged, what it will line up with where it lands; nothing while it can't land. */
  const guides = $derived.by(() => {
    if (drag?.kind !== "room" || !drag.moved || drag.grip || drag.blocked.length > 0 || drag.crossed) return [];
    return guidesFor(landing(drag), rooms, drag.id, movingEdges(drag.handle));
  });
  /** A guide's line, moved onto the tiles' drawn edges when both rooms line up on the same side. */
  function guideLine(g: Guide) {
    const at = g.at + (g.kind === "wall" ? 0 : g.side === "low" ? INSET : g.side === "high" ? -INSET : 0);
    const [from, to] = g.kind === "wall" ? [g.from + INSET, g.to - INSET] : [g.from, g.to];
    return g.axis === "x" ? { x1: at, y1: from, x2: at, y2: to } : { x1: from, y1: at, x2: to, y2: at };
  }
  /** Dots every few pixels, all on one grid, so lines that meet or cross keep their dots in step. */
  function dotted(g: Guide) {
    const step = 6 * unit;
    const from = g.kind === "wall" ? g.from + INSET : g.from;
    return { "stroke-dasharray": `0 ${step}`, "stroke-dashoffset": ((from % step) + step) % step };
  }

  const tinted = $derived(rooms.flatMap((room) => (roomHue(room.color) ? [{ id: room.id, hue: roomHue(room.color)! }] : [])));
</script>

<svelte:window onkeydown={nudge} onkeydowncapture={cornerKeys} />

<div class="house" class:editing class:focused={!!focus && !editing} bind:clientWidth={width} bind:clientHeight={height}>
  {#if width > 0}
    <!-- Room names below are the keyboard-reachable controls; clicking a tile is a shortcut. -->
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <svg
      bind:this={svg}
      viewBox="{box.x} {box.y} {box.w} {box.h}"
      aria-hidden="true"
      class:interactive={!!onpick || editing}
      class:dragging={!!drag?.moved}
      class:turning={!!turning?.moved}
      onclick={pick}
      onpointerdown={grab}
      onpointermove={pull}
      onpointerup={drop}
      onpointercancel={drop}
      ondblclick={(event) => {
        if (editing) addCornerAt(event);
        else if (!(event.target as Element).closest("[data-room]")) app.resetOrbit();
      }}
    >
      <defs>
        <pattern id="dots-{uid}" width="9" height="9" patternUnits="userSpaceOnUse">
          <circle class="tile-dot" cx="4.5" cy="4.5" r="1.7" />
        </pattern>
        <pattern id="dots-on-{uid}" width="9" height="9" patternUnits="userSpaceOnUse">
          <circle class="tile-dot on" cx="4.5" cy="4.5" r="1.7" />
        </pattern>
        <pattern id="dots-bad-{uid}" width="9" height="9" patternUnits="userSpaceOnUse">
          <circle class="tile-dot bad" cx="4.5" cy="4.5" r="1.7" />
        </pattern>
        <pattern id="dots-hit-{uid}" width="9" height="9" patternUnits="userSpaceOnUse">
          <circle class="tile-dot hit" cx="4.5" cy="4.5" r="1.7" />
        </pattern>
        <!-- Coloured rooms get dots of their own colour, mixed into the theme's. -->
        {#each tinted as room (room.id)}
          <pattern id="dots-{room.id}-{uid}" width="9" height="9" patternUnits="userSpaceOnUse">
            <circle cx="4.5" cy="4.5" r="1.7" style:fill="color-mix(in oklab, {room.hue} 45%, var(--tile))" />
          </pattern>
          <pattern id="dots-on-{room.id}-{uid}" width="9" height="9" patternUnits="userSpaceOnUse">
            <circle cx="4.5" cy="4.5" r="1.7" style:fill={room.hue} />
          </pattern>
        {/each}
        <pattern id="grid-{uid}" width={SNAP * 2} height={SNAP * 2} patternUnits="userSpaceOnUse">
          <circle class="grid-dot" cx="0" cy="0" r="1.3" />
        </pattern>
      </defs>

      {#if camera.current.flat > 0.01}
        {@const g = grow(whole, 2000)}
        <g transform={view.matrix(0)} opacity={camera.current.flat}>
          <rect x={g.x} y={g.y} width={g.w} height={g.h} fill="url(#grid-{uid})" />
        </g>
      {/if}

      {#if sparing && camera.current.flat > 0.01}
        {@const t = tile({ rect: sparing }).box!}
        <g opacity={camera.current.flat}>
          <g class="spare" class:lit={spareLit} class:away={!!drag?.moved} transform={view.matrix(0)}>
            <rect class="top" x={t.x} y={t.y} width={t.w} height={t.h} rx="2" />
            <rect x={t.x} y={t.y} width={t.w} height={t.h} rx="2" fill="url(#{spareLit ? 'dots-on' : 'dots'}-{uid})" />
          </g>
        </g>
      {/if}

      {#each ordered as room (room.id)}
        {@const t = tile(room)}
        {@const up = isUp(room.id)}
        {@const lit = up || (editing && room.id === selected)}
        {@const bad = drag?.kind === "room" && drag.id === room.id && (drag.blocked.length > 0 || drag.crossed)}
        {@const hit = drag?.kind === "room" && drag.blocked.some((r) => r.id === room.id)}
        {@const hue = roomHue(room.color)}
        {@const dots = `url(#${bad ? "dots-bad" : hit ? "dots-hit" : lit ? "dots-on" : "dots"}${hue && !bad && !hit ? `-${room.id}` : ""}-${uid})`}
        <g
          class="room"
          class:up
          class:lit
          class:bad
          class:hit
          class:tinted={!!hue}
          class:dim={!editing && !!focus && focus !== room.id}
          style:--room={hue}
          data-room={room.id}
        >
          <!-- The floor, which screen changes line up the house by (see motion.ts). -->
          <polygon class="shadow" points={t.shadow} data-morph-body />
          <g transform="translate(0 {view.project(0, 0, lift(room.id))[1]})">
            {#if camera.current.flat < 0.99}
              {#each t.sides as face (face.key)}
                <polygon class={face.shaded ? "west" : "south"} points={face.points} />
              {/each}
            {/if}
            <g transform={view.matrix(0)}>
              {#if t.box}
                <rect class="top" x={t.box.x} y={t.box.y} width={t.box.w} height={t.box.h} rx="2" />
                <rect x={t.box.x} y={t.box.y} width={t.box.w} height={t.box.h} rx="2" fill={dots} />
              {:else}
                <polygon class="top" points={t.floor} />
                <polygon points={t.floor} fill={dots} />
              {/if}
            </g>
            {#each placedPins.filter((p) => p.roomId === room.id) as pin (pin.id)}
              {@const [px, py] = view.project(pin.x, pin.y, 0)}
              <g class="pin-mark" class:on={pin.on || (editing && room.id === selected)} data-pin={editing ? pin.id : undefined}>
                <circle class="halo" cx={px} cy={py} r={(editing ? 12 : 10) * unit} />
                <circle class="pin" cx={px} cy={py} r={5 * unit} />
              </g>
            {/each}
          </g>
        </g>
      {/each}

      {#if guides.length > 0}
        <g class="guides" transform={view.matrix(0)}>
          {#each guides as g, n (n)}
            <line class={g.kind} {...guideLine(g)} {...dotted(g)} stroke-width={(g.kind === "wall" ? 3.2 : 2) * unit} />
          {/each}
        </g>
      {/if}
    </svg>

    {#each visibleLabels as room (room.id)}
      {@const at = labelAt(room)}
      {@const up = isUp(room.id) || (editing && room.id === selected)}
      {#if onpick && !editing}
        <button
          class="name"
          class:up
          class:dim={!!focus && focus !== room.id}
          style:left="{at.left}px"
          style:top="{at.top}px"
          style:--morph-name="room-{room.id}"
          aria-pressed={focus ? focus === room.id : up}
          onclick={() => onpick(room.id)}>{room.name}</button
        >
      {:else}
        {@const blocked = drag?.kind === "room" && drag.id === room.id ? drag.blocked : []}
        {@const crossed = drag?.kind === "room" && drag.id === room.id && drag.crossed}
        {@const warn = blocked.length > 0 || crossed}
        {@const spot = editing ? nameAt(room, warn) : { ...at, turned: false }}
        <span
          class="name"
          class:up
          class:bad={warn}
          class:still={editing}
          class:turned={spot.turned}
          style:left="{spot.left}px"
          style:top="{spot.top}px"
          style:--morph-name="room-{room.id}"
          bind:offsetWidth={
            null,
            (w) => {
              if (w && !warn) nameWidths[room.id] = w;
            }
          }>{crossed ? "Walls cross" : blocked.length > 0 ? `Overlaps ${nameList(blocked.map((r) => r.name))}` : room.name}</span
        >
      {/if}
    {/each}

    {#each pinLabels as pin (pin.id)}
      {@const at = screen(pin.x, pin.y, lift(pin.roomId))}
      {#if onpinpick && !editing}
        <button
          class="pin-name"
          class:on={pin.on}
          aria-pressed={!!pin.on}
          style:left="{at.left}px"
          style:top="{at.top}px"
          onclick={() => onpinpick(pin.id)}>{pin.name}</button
        >
      {:else if pin.href && !editing}
        <a class="pin-name" href={pin.href} style:left="{at.left}px" style:top="{at.top}px">{pin.name}</a>
      {:else}
        <span class="pin-name still" style:left="{at.left}px" style:top="{at.top}px">{pin.name}</span>
      {/if}
    {/each}

    {#if spareBox && spareTile}
      <div
        class="spare-tile"
        class:away={!!drag?.moved}
        style:left="{spareBox.left}px"
        style:top="{spareBox.top}px"
        style:width="{spareBox.width}px"
        style:height="{spareBox.height}px"
      >
        {@render spareTile({ width: spareBox.width, height: spareBox.height })}
      </div>
    {/if}

    {#if handles}
      <!-- Walls first, so where a short wall's handle meets a corner's, the corner wins. -->
      {#each handles.walls as w (w.index)}
        <div
          class="handle wall"
          class:active={active("wall", w.index)}
          style:left="{w.at.left}px"
          style:top="{w.at.top}px"
          style:transform="rotate({w.angle}deg)"
          style:cursor={w.cursor}
          onpointerdown={(event) => grabHandle(event, { wall: w.index })}
          ondblclick={(event) => addCornerAt(event)}
          aria-hidden="true"
        ></div>
      {/each}
      {#each handles.corners as c (c.index)}
        <div
          class="handle corner"
          class:active={active("corner", c.index)}
          style:left="{c.at.left}px"
          style:top="{c.at.top}px"
          onpointerdown={(event) => grabHandle(event, { corner: c.index })}
          aria-hidden="true"
        >
          {#each c.arms as arm, n (n)}
            <i style:transform="rotate({arm}deg)"></i>
          {/each}
        </div>
      {/each}
    {/if}

    {#if !editing && app.orbited}
      <button class="reset" title="Back to the usual view" aria-label="Back to the usual view" onclick={() => app.resetOrbit()}>
        <svg aria-hidden="true" viewBox="0 0 16 16"><path d="M3 8a5 5 0 1 0 1.6-3.7M3 2.5v2.8h2.8" /></svg>
      </button>
    {/if}
  {/if}
</div>

<style>
  .house {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
  }

  /* Up close, the rooms around the one in focus fade out at the edges. */
  .house.focused {
    --fade-x: linear-gradient(to right, transparent, #000 8%, #000 92%, transparent);
    --fade-y: linear-gradient(to bottom, transparent, #000 8%, #000 92%, transparent);
    -webkit-mask-image: var(--fade-x), var(--fade-y);
    -webkit-mask-composite: source-in;
    mask-image: var(--fade-x), var(--fade-y);
    mask-composite: intersect;
  }

  svg {
    position: absolute;
    inset: 0;
    display: block;
    width: 100%;
    height: 100%;
    touch-action: none;
  }

  svg.interactive .room {
    cursor: pointer;
  }

  .editing svg .room {
    cursor: grab;
  }

  .editing svg.dragging,
  .editing svg.dragging .room {
    cursor: grabbing;
  }

  /* Outside the editor the house can be turned by dragging. */
  .house:not(.editing) svg {
    cursor: grab;
  }

  .house:not(.editing) svg.turning,
  .house:not(.editing) svg.turning .room {
    cursor: grabbing;
  }

  .reset {
    position: absolute;
    right: 8px;
    bottom: 8px;
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    padding: 0;
    border: 0;
    border-radius: var(--radius);
    background: var(--surface-2);
    color: var(--muted);
  }

  .reset:hover {
    background: var(--surface-3);
    color: var(--text);
  }

  .reset svg {
    position: static;
    width: 16px;
    height: 16px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.6;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .editing [data-pin] {
    cursor: move;
  }

  .room {
    transition: opacity 0.4s ease;
  }

  .room.dim {
    opacity: 0.4;
  }

  .tile-dot {
    fill: var(--tile-dot);
  }

  .tile-dot.on {
    fill: var(--accent);
  }

  .tile-dot.bad {
    fill: var(--danger);
  }

  /* The rooms a dragged room would overlap. */
  .tile-dot.hit {
    fill: color-mix(in oklab, var(--danger) 45%, var(--tile));
  }

  .grid-dot {
    fill: var(--grid-dot);
  }

  .top {
    fill: var(--tile);
    transition: fill 0.2s ease;
  }

  svg.interactive .room:not(.lit):hover .top {
    fill: var(--tile-hover);
  }

  .south {
    fill: var(--tile-wall);
  }

  .west {
    fill: var(--tile-wall-dark);
  }

  .lit .top {
    fill: var(--accent-floor);
  }

  .lit .south {
    fill: var(--accent-wall);
  }

  .lit .west {
    fill: var(--accent-wall-dark);
  }

  /* A coloured room: its colour mixed into the theme's tile, faint at
     rest and stronger when lit. */
  .tinted .top {
    fill: color-mix(in oklab, var(--room) 12%, var(--tile));
  }

  svg.interactive .room.tinted:not(.lit):hover .top {
    fill: color-mix(in oklab, var(--room) 18%, var(--tile-hover));
  }

  .tinted .south {
    fill: color-mix(in oklab, var(--room) 12%, var(--tile-wall));
  }

  .tinted .west {
    fill: color-mix(in oklab, var(--room) 12%, var(--tile-wall-dark));
  }

  .tinted.lit .top {
    fill: color-mix(in oklab, var(--room) 22%, var(--bg));
  }

  .tinted.lit .south {
    fill: color-mix(in oklab, var(--room) 34%, var(--bg));
  }

  .tinted.lit .west {
    fill: color-mix(in oklab, var(--room) 26%, var(--bg));
  }

  /* A room dragged onto another one, which it can't be dropped on. */
  .room.bad .top {
    fill: color-mix(in srgb, var(--danger) 16%, var(--bg));
  }

  .shadow {
    fill: transparent;
    transition: fill 0.3s ease;
  }

  .up .shadow {
    fill: color-mix(in srgb, var(--shadow) 55%, transparent);
  }

  .pin {
    fill: var(--pin);
  }

  .halo {
    fill: color-mix(in srgb, var(--pin) 15%, transparent);
  }

  .on .pin {
    fill: var(--text-strong);
  }

  .on .halo {
    fill: color-mix(in srgb, var(--text-strong) 16%, transparent);
  }

  .name,
  .pin-name {
    position: absolute;
    transform: translate(-50%, -50%);
    display: flex;
    align-items: center;
    border: 0;
    white-space: nowrap;
  }

  .name {
    height: 24px;
    padding: 0 8px;
    border-radius: var(--radius-s);
    background: color-mix(in srgb, var(--surface-2) 92%, transparent);
    color: var(--text-2);
    font-size: 12px;
    font-weight: 500;
    transition:
      opacity 0.4s ease,
      background 0.2s ease;
  }

  .name.dim {
    opacity: 0.5;
  }

  /* When the house moves to another screen (see motion.ts), each room's name
     moves on its own, so it keeps its size while the floor grows or shrinks. */
  :global([data-morph="house"]) .name {
    view-transition-name: var(--morph-name);
    view-transition-class: room-name;
  }

  button.name:hover {
    background: var(--surface-4);
    opacity: 1;
  }

  .name.up,
  button.name.up:hover {
    z-index: 1;
    background: var(--accent);
    color: var(--accent-ink);
  }

  /* The warning sits above every other room's name, and the handles. */
  .name.bad {
    z-index: 3;
    background: var(--danger);
    color: var(--bg);
  }

  .still {
    pointer-events: none;
  }

  /* The spot for the next room: a faint tile, lit while a room is being
     named for it, and out of the way while rooms are dragged. */
  .spare {
    pointer-events: none;
    transition: opacity 0.2s ease;
  }

  .spare .top {
    fill: var(--tile);
  }

  .spare:not(.lit) {
    opacity: 0.45;
  }

  .spare.lit .top {
    fill: var(--accent-floor);
  }

  .spare-tile {
    position: absolute;
    z-index: 1;
    display: grid;
    place-items: center;
    transition: opacity 0.2s ease;
  }

  .spare.away,
  .spare-tile.away {
    opacity: 0;
    pointer-events: none;
  }

  /* Up a narrow room, the name reads bottom to top, like on a drawn plan. */
  .name.turned {
    transform: translate(-50%, -50%) rotate(-90deg);
  }

  .pin-name {
    transform: translate(10px, -50%);
    height: 20px;
    padding: 0 6px;
    border-radius: var(--radius-s);
    background: color-mix(in srgb, var(--bg) 85%, transparent);
    color: var(--text);
    font-size: 11px;
  }

  a.pin-name:hover,
  button.pin-name:hover {
    background: var(--surface-4);
  }

  .pin-name.on,
  button.pin-name.on:hover {
    background: var(--accent);
    color: var(--accent-ink);
  }

  /*
   * Resize handles are LED-style dot segments, like the tiles: five dots
   * centred on each edge, and an L of dots on each corner. The box around
   * them is the bigger area you can grab.
   */
  .handle {
    --ink: var(--text-strong);
    position: absolute;
    /* Above every room's name, so a name never hides one. */
    z-index: 2;
    width: 26px;
    height: 26px;
    margin: -13px 0 0 -13px;
    touch-action: none;
  }

  .handle:hover,
  .handle.active {
    --ink: var(--accent);
  }

  /* A wall's handle: five dots along it, the middle one on the wall's middle. */
  .handle.wall::before {
    content: "";
    position: absolute;
    left: 1.5px;
    top: 11.5px;
    width: 23px;
    height: 3px;
    background: repeating-linear-gradient(90deg, var(--ink) 0 3px, transparent 3px 5px);
  }

  /* A corner's handle: an arm of dots down each of its walls, which meet
     at the corner, an L on a square one. */
  .handle.corner {
    cursor: move;
  }

  .handle.corner i {
    position: absolute;
    left: 11.5px;
    top: 11.5px;
    width: 13px;
    height: 3px;
    transform-origin: 1.5px 1.5px;
    background: repeating-linear-gradient(90deg, var(--ink) 0 3px, transparent 3px 5px);
  }

  /* Dotted guides: round dots, never dashes, so every line reads as dots end to end. */
  .guides line {
    fill: none;
    stroke-linecap: round;
    pointer-events: none;
  }

  .guides .wall {
    stroke: var(--accent);
  }

  .guides .edge {
    stroke: color-mix(in oklab, var(--accent) 75%, transparent);
  }
</style>
