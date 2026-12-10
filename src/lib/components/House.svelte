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
  import { layoutRails, railLine, type Anchor, type RailSpot } from "../callouts";
  import {
    SNAP,
    TILT_RANGE,
    atLeast,
    bounds,
    cameraBox,
    clampToRoom,
    contains,
    cornersOf,
    declutter,
    facingWalls,
    focusArea,
    focusNear,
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
    type Label,
    type LabelSpot,
    type Orbit,
    type ViewBox,
    union,
    type RoomShape,
    type ZoneShape,
    zoneFits,
  } from "../plan";
  import {
    addCorner,
    brushCells,
    cellsOf,
    distanceToWalls,
    insetPolygon,
    inside,
    isSimple,
    middleOf,
    moveCorner,
    moveCornerSquare,
    moveWallAt,
    nearestWall,
    outlineOfCells,
    outwardNormals,
    pieceToKeep,
    rectCorners,
    removeCorner,
    translate,
    holesIn,
    withoutFolds,
    withoutSlivers,
  } from "../shape";

  interface Props {
    rooms: RoomShape[];
    /** Rooms to raise and colour. */
    raised?: string[];
    pins?: HousePin[];
    /**
     * Which rooms' names to show: out on callouts at the sides of the stage
     * (in the editor, and on a stage too narrow for them, on the rooms).
     * Up close on a room, only its own shows. `hover` shows only the room
     * pointed at, and once the camera lands on the spot being located, its
     * room, the room's zones and its named furniture, each from its own
     * marker, with the spot's place on the plan under what's on it. Any
     * room pointed at shows its name. With `onpick` they become buttons.
     */
    labels?: "all" | "raised" | "hover" | "none";
    /** The room the camera moves in on, or a zone, which it moves in closer on. */
    focus?: string | null;
    /**
     * A spot in the room in focus, like the furniture an item is on, that the
     * camera moves in on as close as on a zone.
     */
    near?: Point | null;
    onpick?: (roomId: string) => void;
    /** Makes the furniture names in the room in focus buttons. */
    onpinpick?: (pinId: string) => void;
    /** Parts of rooms, like the kitchen of an open-plan room, drawn on their floors. */
    zones?: ZoneShape[];
    /** Makes the zone names in the room in focus buttons. */
    onzonepick?: (zoneId: string) => void;
    /** The flat floor-plan editor. */
    editing?: boolean;
    /** The room or zone being edited. */
    selected?: string | null;
    onselect?: (roomId: string | null) => void;
    /** A room or zone moved or reshaped: its box, and its corners when it isn't a rectangle. */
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
    /**
     * Corners move on their own, at any angle, instead of resizing the room
     * with its walls kept square. Holding Alt (Option) does the other one.
     */
    freeCorners?: boolean;
    /** Dragging over the plan adds squares of floor to the selected room or zone. */
    painting?: boolean;
    /** While painting, the brush takes floor away instead. Alt does the other one. */
    erasing?: boolean;
    /** Pixels along the top of the stage kept clear of the plan, for something laid over it. */
    clearTop?: number;
    /**
     * A spot to point out, like where an item is kept: once the camera has
     * landed, crosshairs run through it along the plan, it pings, and its
     * place on the plan is shown beside it, or `tag` in its place.
     */
    locate?: (Point & { roomId: string; tag?: string }) | null;
  }

  let {
    rooms,
    raised = [],
    pins = [],
    labels = "none",
    focus = null,
    near = null,
    onpick,
    onpinpick,
    zones = [],
    onzonepick,
    editing = false,
    selected = null,
    onselect,
    onmove,
    onpinmove,
    spare = null,
    spareLit = false,
    spareTile,
    pickedCorner = $bindable(null),
    freeCorners = false,
    painting = false,
    clearTop = 0,
    erasing = false,
    locate = null,
  }: Props = $props();

  const LIFT = 20;
  const THICK = 6;
  const INSET = 4;
  /**
   * Floors are drawn with a dot on every point of the grid rooms snap to, so
   * every wall meets the dots the same way and a zone's walls run along a
   * row of dots: that row is left out, which splits the zone off.
   */
  const DOT = { pitch: SNAP, r: 1.9 };
  /** How much closer than the whole house the camera may come on a zone in focus. */
  const ZONE_ZOOM = 4;
  /** Painting floor: the grid squares a room is made of, and the brush, two of them across. */
  const CELL = SNAP;
  const BRUSH = SNAP * 2;
  /** Let go this many pixels short of another room's edge, a room is pulled onto it. */
  const MAGNET = 6;
  const PAD = 24;
  /** Names go out to the sides on a stage at least this wide, and stay on the rooms on a narrower one. */
  const RAILS_FROM = 420;
  /** Room between a column's names and the edge of the stage, and between a name and its line. */
  const RAIL_EDGE = 12;
  const RAIL_GAP = 6;
  /** Where the plan position of a spot being pointed out sits from it, in pixels. */
  const TAG = { dx: 14, dy: -32 };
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
    /** For a zone, its room. */
    parent: RoomShape | null;
    /** The rooms, or zones of the same room, it would overlap if dropped now. */
    blocked: RoomShape[];
    /** Its walls would cross each other if dropped now. */
    crossed: boolean;
    /** A zone that would stick out of its room if dropped now. */
    outside: boolean;
    /** A room's zones that wouldn't fit in it if dropped now. */
    strays: ZoneShape[];
    /** How far the magnet would shift it on each axis, if at all, when let go. */
    pull: { dx: number | null; dy: number | null };
    /**
     * Floor being added or taken away: its squares, where the brush was
     * last, squares it went over that couldn't change yet, and why not.
     */
    paint: {
      cells: Set<string>;
      erase: boolean;
      last: Point;
      pending: Set<string>;
      why: string | null;
      /** Another room or zone the press was on, picked if this turns out to be a click that changed nothing. */
      other: string | null;
      /** How far the pointer has gone from where it was pressed, in pixels. */
      travel: number;
    } | null;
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
  const sparing = $derived(editing && spare && !painting ? spare : null);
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
  /** A zone in focus, which the camera moves in closer on than on a room. */
  const focusZone = $derived(focus ? (zones.find((z) => z.id === focus) ?? null) : null);
  /** The room in focus: the one asked for, or the one around the zone asked for. */
  const focusRoom = $derived(focusZone ? focusZone.roomId : focus);
  const area = $derived.by(() => {
    if (editing) return editArea ?? grow(whole, 60);
    if (focusZone) return focusArea(focusZone.rect, whole, ZONE_ZOOM);
    if (near && focusRoom) return focusNear(near, whole, ZONE_ZOOM);
    const room = focusRoom ? rooms.find((r) => r.id === focusRoom) : undefined;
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
  /** The camera has come to rest where it's headed (worked out from the shot, which moves on as soon as the focus does). */
  const landed = $derived.by(() => {
    const want = shot();
    return (["flat", "x", "y", "w", "h"] as const).every((k) => Math.abs(camera.current[k] - want[k]) < (k === "flat" ? 0.01 : 0.5));
  });
  /** The spot to point out, outside the editor. */
  const spot = $derived(editing ? null : locate);
  // Rooms' names sit in columns at the sides (see callouts.ts), so the
  // house is framed between them. The columns are as wide as the longest
  // name, and ease in and out as the editor, which has none, comes and goes.
  const callouts = $derived(!editing && labels !== "none" && width >= RAILS_FROM);
  /**
   * Up close on the spot being located, its room, the room's zones and its
   * named furniture all get callouts, in place of names beside them.
   */
  const closeUp = $derived(callouts && labels === "hover" && !!spot && !!focusRoom);
  let railWidths = $state<Record<string, number>>({});
  /** The most a column may take: a long name is cut short. */
  const railMost = $derived(width * 0.24);
  const railWidth = $derived.by(() => {
    if (!callouts) return 0;
    const widest = Math.max(
      0,
      ...callList.map((c) => railWidths[c.key] ?? Math.max(c.name.length * 7.6 + 30, (c.note?.length ?? 0) * 7 + 12)),
    );
    return Math.min(Math.max(widest + RAIL_EDGE + RAIL_GAP, 64), railMost);
  });
  const rail = new Tween(0, { duration: 650, easing: cubicInOut });
  let hadWidth = false;
  $effect(() => {
    // The columns ease in and out, like with the editor, which has none;
    // a small change, like a name measured, is made at once.
    const next = railWidth;
    untrack(() => {
      if (hadWidth && width > 0 && Math.abs(next - rail.target) > 12) rail.target = next;
      else void rail.set(next, { duration: 0 });
      hadWidth = width > 0;
    });
  });
  /** The strip kept clear at the top, easing open and shut. */
  const clear = new Tween(0, { duration: 300, easing: cubicInOut });
  $effect(() => {
    clear.target = clearTop;
  });
  /**
   * Fits the camera's view into the stage, between the columns. With a
   * strip kept clear at the top, the plan moves down and shrinks only as
   * far as it must for the rooms (from `content`, their top in the view)
   * to start under it: the air round them may go under the strip.
   */
  function framed(seen: ViewBox, columns: number, top = 0, content = seen.y): ViewBox {
    const w = Math.max(width - 2 * columns, 1);
    let below = 0;
    let fit = frame(seen, { w, h: height }, PAD);
    for (let i = 0; i < 6 && top > 0; i++) {
      const starts = below + (content - fit.y) * (w / fit.w);
      if (starts >= top - 0.5) break;
      below = Math.min(below + top - starts, height - 1);
      fit = frame(seen, { w, h: Math.max(height - below, 1) }, PAD);
    }
    if (!columns && !below) return fit;
    const scale = w / fit.w;
    return { x: fit.x - columns / scale, y: fit.y - below / scale, w: fit.w + (2 * columns) / scale, h: fit.h + below / scale };
  }
  const box = $derived(
    framed(cameraBox(camera.current, view, LIFT, THICK), rail.current, clear.current, cameraBox(whole, view, LIFT, THICK).y),
  );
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
  /** Zones as drawn: moving with their room, under the pointer while dragged, easing while they settle. */
  const shownZones = $derived(
    zones.map((zone) => {
      const at = (corners: Point[]) => ({ ...zone, ...footprint(corners), corners });
      if (drag?.kind === "room" && drag.id === zone.id) return at(drawnCorners(drag));
      const easing = easedCorners(zone.id);
      if (easing) return at(easing);
      const own = cornersOf(zone);
      if (drag?.kind === "room" && drag.id === zone.roomId && !drag.handle && !drag.grip && !drag.paint) {
        return at(translate(own, drag.rect.x - drag.from.x, drag.rect.y - drag.from.y));
      }
      const room = easedCorners(zone.roomId);
      if (room && settling && !settling.resize) {
        return at(translate(own, room[0].x - settling.to[0].x, room[0].y - settling.to[0].y));
      }
      return { ...zone, corners: own };
    }),
  );
  /** A room or a zone, by id. */
  const areaOf = (id: string | null): RoomShape | ZoneShape | undefined =>
    id ? (rooms.find((r) => r.id === id) ?? zones.find((z) => z.id === id)) : undefined;
  const zonesOf = (roomId: string) => zones.filter((z) => z.roomId === roomId);
  const selectedZone = $derived(zones.find((z) => z.id === selected) ?? null);

  /** A room rises when it, or one of its zones, is what the screen is about. */
  const isUp = (id: string) => !editing && (raised.includes(id) || zonesOf(id).some((z) => raised.includes(z.id)));

  // Raised rooms rise and settle over a short tween of their own, so the
  // tiles and their names move together.
  let wasUp = $state<string[]>([]);
  let nowUp = $state<string[]>(untrack(() => (editing ? [] : [...raised])));
  const rise = new Tween(1, { duration: 300, easing: cubicOut });
  $effect(() => {
    const next = editing ? [] : rooms.filter((r) => isUp(r.id)).map((r) => r.id);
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
        Number(editing && (a.id === selected || a.id === selectedZone?.roomId)) -
          Number(editing && (b.id === selected || b.id === selectedZone?.roomId)) ||
        view.depth(a.rect) - view.depth(b.rect),
    ),
  );

  /** Pins follow a room that's being dragged, and stay inside one being resized. */
  const placedPins = $derived(
    pins.map((pin) => {
      if (drag?.kind === "pin" && drag.id === pin.id) return { ...pin, ...drag.point };
      if (drag?.kind === "room" && (drag.id === pin.roomId || drag.id === pin.zoneId)) {
        if (drag.handle || drag.grip || drag.paint) return { ...pin, ...clampToRoom(pin, footprint(drawnCorners(drag))) };
        return { ...pin, x: pin.x + drag.rect.x - drag.from.x, y: pin.y + drag.rect.y - drag.from.y };
      }
      // The furniture already has its final spot; it eases in with its room or zone.
      const easing = settling && (settling.id === pin.zoneId || settling.id === pin.roomId) ? easedCorners(settling.id) : null;
      if (easing && settling) {
        if (settling.resize) return { ...pin, ...clampToRoom(pin, footprint(easing)) };
        return { ...pin, x: pin.x + easing[0].x - settling.to[0].x, y: pin.y + easing[0].y - settling.to[0].y };
      }
      return pin;
    }),
  );

  /** The floor as drawn: a little in from the walls, so rooms side by side show a gap. */
  function floorOf(room: { rect: Rect; outline?: Point[] | null }, inset = INSET): Point[] {
    if (!room.outline) {
      const { x, y, w, h } = room.rect;
      return rectCorners({ x: x + inset, y: y + inset, w: Math.max(w - 2 * inset, 1), h: Math.max(h - 2 * inset, 1) });
    }
    return insetPolygon(room.outline, inset);
  }

  // The middle of a shaped room or zone is found by a search (middleOf),
  // far too slow to run for every room on every frame the house moves, so
  // it's worked out once per outline and remembered. Outlines are replaced,
  // never changed in place, so a new shape is a new key.
  const outlineMiddles = new WeakMap<Point[], Point>();
  const floorMiddles = new WeakMap<Point[], Point>();
  /** The middle of an area's outline, or of its floor as drawn (`floor`). */
  function middleOfArea(area: { rect: Rect; outline?: Point[] | null }, floor = false): Point {
    const { outline, rect } = area;
    if (!outline) return { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
    const seen = floor ? floorMiddles : outlineMiddles;
    let at = seen.get(outline);
    if (!at) {
      // Plain points: reading them through the state proxy slows the search right down.
      const plain = outline.map((p) => ({ x: p.x, y: p.y }));
      at = middleOf(floor ? insetPolygon(plain, INSET) : plain);
      seen.set(outline, at);
    }
    return at;
  }
  /** How far in from its edges a room's or zone's outline is drawn. */
  const pointList = (pts: Point[]) => pts.map((p) => `${p.x},${p.y}`).join(" ");
  /**
   * The band along a zone's walls that covers its room's dots there: as wide
   * as the gap between a floor and its walls each side, so it stops short of
   * the zone's panel. Its two rings are filled even-odd.
   */
  const SEAM = INSET - 0.5;
  function seamOf(corners: Point[]): string {
    const ring = (pts: Point[]) => `M${pts.map((p) => `${p.x},${p.y}`).join("L")}Z`;
    return ring(insetPolygon(corners, -SEAM)) + ring(insetPolygon(corners, SEAM));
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
    return middleOfArea(room);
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
    const at = middleOfArea(room, true);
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

  /** Zone names: all of them in the editor, and the ones in the room in focus, or lit, on the house. */
  const visibleZones = $derived(
    editing
      ? shownZones
      : labels === "none" || closeUp
        ? []
        : shownZones.filter((z) => z.roomId === focusRoom || raised.includes(z.id)),
  );

  /** Where a zone's name goes: tucked into its top corner on the plan, in its middle on the house. */
  function zoneNameAt(zone: ZoneShape) {
    const floor = floorOf(zone);
    if (settled) {
      const corner = floor.reduce((best, p) => (p.x + p.y < best.x + best.y ? p : best), floor[0]);
      const at = screen(corner.x, corner.y);
      return { left: at.left + 8, top: at.top + 8, corner: true };
    }
    const middle = middleOfArea(zone, true);
    return { ...screen(middle.x, middle.y, lift(zone.roomId) + 10), corner: false };
  }

  /** Furniture names shown beside their pins. */
  const pinLabels = $derived(
    closeUp ? [] : placedPins.filter((pin) => pin.name && pin.roomId === (editing ? selected : focusRoom)),
  );

  // Names on the house step aside for each other, so a room's name, its
  // zones' and its furniture's never pile up: what the screen is about keeps
  // its spot, then zones, then furniture, then the room's own name, then the
  // rooms around it, which are left out when there's no room for them. Spots
  // are worked out where the camera is headed, so names don't hop about
  // while it moves.

  /** How wide each name is drawn on the house, by kind and id. */
  let labelWidths = $state<Record<string, number>>({});
  const measured = (key: string) => (w: number | null | undefined) => {
    if (w && labelWidths[key] !== w) labelWidths[key] = w;
  };

  const restView = $derived(projector(camera.target.flat, app.orbit.target));
  const restBox = $derived(
    framed(cameraBox(camera.target, restView, LIFT, THICK), railWidth, clearTop, cameraBox(whole, restView, LIFT, THICK).y),
  );
  function restScreen(x: number, y: number, z = 0) {
    const [sx, sy] = restView.project(x, y, z);
    return { left: ((sx - restBox.x) / restBox.w) * width, top: ((sy - restBox.y) / restBox.h) * height };
  }
  const restLift = (id: string) => (nowUp.includes(id) ? LIFT : 0);

  const spots = $derived.by((): Map<string, LabelSpot> => {
    if (width === 0) return new Map();
    if (editing) return editorSpots();
    const boxes: Label[] = [];
    for (const zone of visibleZones) {
      const at = middleOfArea(zone, true);
      const { left, top } = restScreen(at.x, at.y, restLift(zone.roomId) + 10);
      const key = `zone:${zone.id}`;
      const w = labelWidths[key] ?? zone.name.length * 7.4 + 12;
      boxes.push({ id: key, x: left, y: top, w, h: 18, rank: raised.includes(zone.id) ? 0 : 1 });
    }
    for (const pin of pinLabels) {
      const { left, top } = restScreen(pin.x, pin.y, restLift(pin.roomId));
      const key = `pin:${pin.id}`;
      const w = labelWidths[key] ?? (pin.name?.length ?? 0) * 6.2 + 12;
      boxes.push({ id: key, x: left + 10, y: top, w, h: 20, side: true, rank: pin.on ? 0 : 2, optional: !pin.on });
    }
    for (const room of callouts ? [] : visibleLabels) {
      const at = middle(room);
      const { left, top } = restScreen(at.x, at.y, restLift(room.id) + 10);
      const key = `room:${room.id}`;
      const w = labelWidths[key] ?? room.name.length * 6.8 + 16;
      const own = room.id === focusRoom;
      const rank = own && raised.includes(room.id) ? 0 : own ? 3 : 4;
      boxes.push({ id: key, x: left, y: top, w, h: 24, rank, optional: !!focusRoom && !own });
    }
    // The pins in view up close, and the lit ones, so no name covers one.
    const dots = placedPins
      .filter((pin) => pin.roomId === focusRoom || pin.on)
      .map((pin) => {
        const { left, top } = restScreen(pin.x, pin.y, restLift(pin.roomId));
        return { x: left - 6, y: top - 6, w: 12, h: 12 };
      });
    // The spot being pointed out, and its plan position, come first.
    if (spot) {
      const { left, top } = restScreen(spot.x, spot.y, restLift(spot.roomId));
      dots.push({ x: left - 10, y: top - 10, w: 20, h: 20 });
      const w = labelWidths.locate ?? 110;
      dots.push({ x: left + TAG.dx, y: top + TAG.dy, w, h: 20 });
    }
    return declutter(boxes, dots);
  });
  /**
   * In the editor, rooms' names keep the spots that clear the handles
   * (nameAt), and the selected room's zone and furniture names step aside
   * for them and for each other.
   */
  function editorSpots(): Map<string, LabelSpot> {
    if (!settled) return new Map();
    const boxes: Label[] = [];
    for (const room of visibleLabels) {
      const at = nameAt(room, false);
      const w = nameWidths[room.id] ?? room.name.length * 7 + 16;
      boxes.push({ id: `room:${room.id}`, x: at.left, y: at.top, w: at.turned ? 24 : w, h: at.turned ? w : 24, rank: 0 });
    }
    for (const zone of visibleZones) {
      const at = zoneNameAt(zone);
      const key = `zone:${zone.id}`;
      const w = labelWidths[key] ?? zone.name.length * 7.4 + 12;
      // Tucked into its corner, it hangs from its top left.
      const x = at.corner ? at.left + w / 2 : at.left;
      const y = at.corner ? at.top + 9 : at.top;
      boxes.push({ id: key, x, y, w, h: 18, rank: zone.id === selected ? 1 : 2 });
    }
    for (const pin of pinLabels) {
      const { left, top } = screen(pin.x, pin.y);
      const key = `pin:${pin.id}`;
      const w = labelWidths[key] ?? (pin.name?.length ?? 0) * 6.2 + 12;
      boxes.push({ id: key, x: left + 10, y: top, w, h: 20, side: true, rank: 3 });
    }
    // Names here let clicks through, so they may cover a pin you need to grab.
    return declutter(boxes);
  }
  const NO_SPOT: LabelSpot = { dx: 0, dy: 0, hidden: false };
  const spotOf = (key: string) => spots.get(key) ?? NO_SPOT;

  // Callouts: each room's name in a column at the side, joined to a marker
  // on its floor (or to the spot being located in it) by a leader line.
  // Their spots are worked out where the camera is headed; the names glide
  // there while the lines, drawn from the markers as they are now, ride
  // along with the rooms. While the house is turned by hand they hold
  // their spots, and find new ones when it's let go.

  /** The room under the pointer, or whose name has the keyboard focus. */
  let pointed = $state<string | null>(null);
  /**
   * Where a room's or zone's marker goes: its middle, or up close, when
   * that's out of sight, the nearest point of its floor that's in sight
   * (and for a room, off its zones).
   */
  function markerOf(area: { id: string; rect: Rect; outline?: Point[] | null }, roomId: string, avoid: ZoneShape[] = []): Point {
    const at = middleOfArea(area);
    if (!closeUp) return at;
    const z = restLift(roomId);
    const seen = (p: Point) => {
      const { left, top } = restScreen(p.x, p.y, z);
      return left > 40 && left < width - 40 && top > 40 && top < height - 40;
    };
    if (seen(at) && !avoid.some((zone) => inZone(zone, at))) return at;
    const floor = floorOf(area, INSET + 6);
    let best: Point | null = null;
    for (let x = area.rect.x; x <= area.rect.x + area.rect.w; x += SNAP) {
      for (let y = area.rect.y; y <= area.rect.y + area.rect.h; y += SNAP) {
        const p = { x, y };
        if (!inside(floor, p) || avoid.some((zone) => inZone(zone, p)) || !seen(p)) continue;
        if (!best || Math.hypot(p.x - at.x, p.y - at.y) < Math.hypot(best.x - at.x, best.y - at.y)) best = p;
      }
    }
    return best ?? at;
  }
  /** A point on a zone's floor, walls included. */
  const inZone = (zone: ZoneShape, p: Point) => inside(floorOf(zone, 0), p);

  interface Called {
    /** The room's, zone's or furniture's id. */
    key: string;
    name: string;
    /** A room's number; zones and furniture have none. */
    code: string;
    /** Where its line starts on the plan (a room's or zone's marker when left out), and the room it's in. */
    at: Point | null;
    roomId: string;
    /** A ring on the floor marks where the line starts; furniture has its pin. */
    ring: boolean;
    /** What the screen is about: a tag in the accent. */
    lit: boolean;
    /** On the way to it, up close: the room and zone it's in. */
    path: boolean;
    /** Small words under the name: the spot's place on the plan, or that it has none yet. */
    note: string | null;
    isRoom: boolean;
  }
  /** Everything that gets a callout, by name (what the columns are sized by). */
  const callList = $derived.by((): Called[] => {
    if (!callouts) return [];
    const all: Called[] = shown.map((room, n) => ({
      key: room.id,
      name: room.name,
      code: String(n + 1).padStart(2, "0"),
      at: null,
      roomId: room.id,
      ring: true,
      lit: !closeUp && isLit(room.id),
      path: closeUp && room.id === focusRoom,
      note: null,
      isRoom: true,
    }));
    if (!closeUp || !spot) return all;
    const roomId = focusRoom!;
    // Up close, only the room the spot is in and what's in it are called out.
    const items = all.filter((c) => c.key === roomId);
    const there = (p: Point) => Math.abs(p.x - spot.x) < 0.5 && Math.abs(p.y - spot.y) < 0.5;
    const plan = spot.tag ?? `X ${Math.round(spot.x)} · Y ${Math.round(spot.y)}`;
    const pinned = placedPins.filter((pin) => pin.name && pin.roomId === roomId);
    const onPin = pinned.find((pin) => pin.on && there(pin));
    for (const zone of shownZones.filter((z) => z.roomId === roomId)) {
      const lit = raised.includes(zone.id);
      items.push({
        key: zone.id,
        name: zone.name,
        code: "",
        at: null,
        roomId,
        ring: true,
        lit: lit && !onPin,
        path: lit,
        note: lit && !onPin ? plan : null,
        isRoom: false,
      });
    }
    for (const pin of pinned) {
      items.push({
        key: pin.id,
        name: pin.name!,
        code: "",
        at: pin,
        roomId,
        ring: false,
        lit: pin === onPin,
        path: !!pin.on,
        note: pin === onPin ? plan : null,
        isRoom: false,
      });
    }
    // Nothing else is where it is: the room is.
    const room = items.find((c) => c.key === roomId);
    if (room && !items.some((c) => c.note)) Object.assign(room, { lit: true, note: plan });
    return items;
  });
  /** Each with where its line starts. */
  const callItems = $derived(
    callList.map((c) => {
      if (c.at) return { ...c, point: c.at };
      const room = rooms.find((r) => r.id === c.key);
      const area = room ?? zones.find((z) => z.id === c.key)!;
      const avoid = room && closeUp && room.id === focusRoom ? zonesOf(room.id) : [];
      return { ...c, point: markerOf(area, c.roomId, avoid) };
    }),
  );
  let heldRails: Map<string, RailSpot> | null = null;
  const railSpots = $derived.by((): Map<string, RailSpot> => {
    if (!callouts || width === 0) return new Map();
    if (turning?.moved && heldRails) return heldRails;
    const anchors: Anchor[] = callItems.map((c) => {
      const { left, top } = restScreen(c.point.x, c.point.y, restLift(c.roomId));
      return { id: c.key, x: left, y: top };
    });
    heldRails = layoutRails(anchors, { w: width, h: height }, width / 2, railWidth, closeUp);
    return heldRails;
  });
  /** The names' heights, gliding from spot to spot. */
  const railY = new Tween<Record<string, number>>({}, { duration: 450, easing: cubicInOut });
  $effect(() => {
    const next = Object.fromEntries([...railSpots].map(([id, at]) => [id, at.y]));
    untrack(() => {
      const now = railY.current;
      railY.set(Object.fromEntries(Object.keys(next).map((id) => [id, now[id] ?? next[id]])), { duration: 0 });
      railY.target = next;
    });
  });
  const isLit = (id: string) => raised.includes(id) || zonesOf(id).some((z) => raised.includes(z.id));
  /** Whose names show without being pointed at. */
  function calledOut(c: Called) {
    if (labels === "hover") return closeUp && landed && (c.roomId === focusRoom || c.key === focusRoom);
    if (focusRoom) return c.key === focusRoom;
    return labels === "all" || isLit(c.key);
  }
  /** Each callout as drawn now. Up close on a spot, they draw out one after another, the way down first. */
  const railsNow = $derived.by(() => {
    const order = [...callItems].sort((a, b) => Number(b.isRoom) - Number(a.isRoom) || Number(b.path) - Number(a.path));
    return callItems.flatMap((c) => {
      const at = railSpots.get(c.key);
      if (!at) return [];
      const a = screen(c.point.x, c.point.y, lift(c.roomId));
      const x = at.side < 0 ? rail.current : width - rail.current;
      const y = railY.current[c.key] ?? at.y;
      return [
        {
          ...c,
          side: at.side,
          x,
          y,
          line: railLine(a.left, a.top, at.side, x, y).join(" "),
          // Not while the house lies flat, or tips up out of the editor.
          shown: camera.current.flat < 0.02 && (calledOut(c) || pointed === c.key),
          dim: closeUp && !c.isRoom && !c.path,
          turn: closeUp ? order.indexOf(c) : 0,
        },
      ];
    });
  });
  /** The rings to draw on each room's floor, and whether they show. */
  const rings = $derived(
    railsNow.filter((c) => c.ring).map((c) => ({ key: c.key, roomId: c.roomId, at: c.point, shown: c.shown, lit: c.lit, turn: c.turn })),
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
    // A room's zones are picked once the room, or one of its zones, is: the
    // first press on a room is for the room.
    const zoneId = target.closest("[data-zone]")?.getAttribute("data-zone");
    const zone = zones.find((z) => z.id === zoneId && (selected === z.roomId || selectedZone?.roomId === z.roomId));
    const area = painting ? areaOf(selected) : undefined;
    let picked: string;
    if (area) {
      // Floor mode: every press is a stroke of the brush on the room picked,
      // so one can start outside it, on another room. A click there that
      // changes nothing picks that room (or another zone of the same room).
      const home = "roomId" in area ? area.roomId : area.id;
      const other = roomId && roomId !== home ? roomId : zoneId && "roomId" in area && zoneId !== area.id ? zoneId : null;
      const cells = cellsOf(cornersOf(area), CELL);
      const erase = erasing !== event.altKey;
      const paint = { cells, erase, last: start, pending: new Set<string>(), why: null, other, travel: 0 };
      drag = { ...roomDrag(area, null, null, false, start), moved: true, paint };
      stamp(drag, start);
      picked = area.id;
    } else if (pin && room) {
      drag = { kind: "pin", id: pin.id, room, from: pin, point: pin, start, moved: false };
      picked = pin.zoneId && selectedZone?.id === pin.zoneId ? pin.zoneId : room.id;
    } else if (zone) {
      drag = roomDrag(zone, null, null, false, start);
      picked = zone.id;
    } else if (room) {
      drag = roomDrag(room, null, null, false, start);
      picked = room.id;
    } else {
      onselect?.(null);
      return;
    }
    if (picked !== selected) onselect?.(picked);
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
    const parent = "roomId" in room ? (rooms.find((r) => r.id === room.roomId) ?? null) : null;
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
      parent,
      blocked: [],
      crossed: false,
      outside: false,
      strays: [],
      pull: { dx: null, dy: null },
      paint: null,
    };
  }

  /** A room or zone, and a zone's own room: what to check it against. */
  type Canvas = Pick<RoomDrag, "id" | "parent">;
  const canvasOf = (area: RoomShape): Canvas => ({
    id: area.id,
    parent: "roomId" in area ? (rooms.find((r) => r.id === area.roomId) ?? null) : null,
  });
  /** What a dragged room or zone can't overlap: the other rooms, or its room's other zones. */
  const peers = (d: Canvas): RoomShape[] => (d.parent ? zonesOf(d.parent.id) : rooms).filter((r) => r.id !== d.id);
  /** What it lines up with and is pulled onto: those, and a zone's own room. */
  const neighbours = (d: RoomDrag): RoomShape[] => (d.parent ? [...peers(d), d.parent] : peers(d));
  /** Whether it can't be dropped where it is. */
  const stuck = (d: RoomDrag) => d.blocked.length > 0 || d.crossed || d.outside || d.strays.length > 0;

  /** Why a room or zone can't go where it's dragged, for its name tag. */
  function warning(d: RoomDrag): string {
    if (d.crossed) return "Walls cross";
    if (d.outside) return `Keep it in ${d.parent?.name}`;
    if (d.blocked.length > 0) return `Overlaps ${nameList(d.blocked.map((r) => r.name))}`;
    return `${nameList(d.strays.map((z) => z.name))} wouldn't fit`;
  }

  /** Whether some corners are a fine spot for a room or zone: walls not crossing, nothing overlapped, zones in their room. */
  function check(area: RoomShape, corners: Point[]) {
    const crossed = !isSimple(corners);
    const fp = footprint(corners);
    const parent = "roomId" in area ? rooms.find((r) => r.id === area.roomId) : undefined;
    return {
      crossed,
      blocked: crossed ? [] : overlapping(fp, (parent ? zonesOf(parent.id) : rooms).filter((r) => r.id !== area.id), area.id),
      outside: !crossed && !!parent && !zoneFits(fp, parent),
      strays: crossed || parent ? [] : zonesOf(area.id).filter((z) => !zoneFits(z, fp)),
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
    for (const room of neighbours(d)) {
      for (const c of cornersOf(room)) {
        const distance = Math.hypot(c.x - p.x, c.y - p.y);
        if (distance <= reach && (!best || distance < best.distance)) best = { at: c, distance };
      }
    }
    if (best) return best.at;
    // Onto a wall, at the grid's point on it if there is one, so a corner
    // slid along a wall square to the plan still lands on the grid.
    const grid = { x: snap(p.x), y: snap(p.y) };
    let wallOf: Point[] | null = null;
    for (const room of neighbours(d)) {
      const wall = nearestWall(cornersOf(room), p);
      if (wall.distance <= reach && (!best || wall.distance < best.distance)) [best, wallOf] = [wall, cornersOf(room)];
    }
    if (!best || !wallOf) return grid;
    return distanceToWalls(wallOf, grid) < 1e-6 ? grid : best.at;
  }

  // Painting floor on and off, a brush of squares at a time.

  /** The brush's top-left corner for a point: on the grid, the brush as near centred on it as it goes. */
  const brushAt = (p: Point): Point => ({
    x: Math.round((p.x - BRUSH / 2) / CELL) * CELL,
    y: Math.round((p.y - BRUSH / 2) / CELL) * CELL,
  });
  const middleOfCell = (key: string): Point => {
    const [x, y] = key.split(",").map(Number);
    return { x: x + CELL / 2, y: y + CELL / 2 };
  };
  /** Whether a square may be painted on: not in another room (or zone), and a zone's inside its room. */
  function paintable(c: Canvas, key: string) {
    const m = middleOfCell(key);
    if (c.parent && !inside(cornersOf(c.parent), m)) return false;
    return !peers(c).some((r) => inside(cornersOf(r), m));
  }
  /** Whether a square must stay: under one of a room's zones. */
  const kept = (c: Canvas, key: string) => !c.parent && zonesOf(c.id).some((z) => inside(cornersOf(z), middleOfCell(key)));

  /** Why floor can't be taken from the middle of a room. */
  const HOLE = "Rooms can't have holes: start at a wall";

  /**
   * What a brush does: the squares after it and their outline (null when
   * nothing changed), the squares it couldn't change yet, and why not.
   */
  type Painted = { cells: Set<string>; outline: Point[] | null; left: string[]; why: string | null };

  /**
   * Some squares added to a room or zone, or taken away: all at once, or
   * failing that, one at a time while any will go. Adding floor round
   * empty floor fills it in too. Taking floor away also takes the strips
   * one square wide it leaves along a wall, and any piece it cuts off: the
   * piece with the zones stays, or the biggest.
   */
  function painted(c: Canvas, cells: Set<string>, keys: string[], erase: boolean): Painted {
    const area = areaOf(c.id);
    const nothing = (why: string | null): Painted => ({ cells, outline: null, left: [], why });
    if (!area) return nothing(null);
    let want: string[];
    if (erase) {
      const mine = keys.filter((k) => cells.has(k));
      want = mine.filter((k) => !kept(c, k));
      if (want.length === 0) {
        const under = zonesOf(c.id).filter((z) => mine.some((k) => inside(cornersOf(z), middleOfCell(k))));
        if (under.length === 0) return nothing(null);
        return nothing(`Under ${nameList(under.map((z) => z.name))}: move ${under.length > 1 ? "them" : "it"} first`);
      }
    } else {
      const fresh = keys.filter((k) => !cells.has(k));
      want = fresh.filter((k) => paintable(c, k));
      if (want.length === 0) {
        const there = peers(c).filter((r) => fresh.some((k) => inside(cornersOf(r), middleOfCell(k))));
        if (there.length > 0) return nothing(`${nameList(there.map((r) => r.name))} ${there.length > 1 ? "are" : "is"} in the way`);
        return nothing(fresh.length > 0 && c.parent ? `Keep it inside ${c.parent.name}` : null);
      }
    }
    // Floor under zones stays, and so do strips that were thin already.
    const zoneCells = new Set(erase ? [...cells].filter((k) => kept(c, k)) : []);
    const solid = withoutSlivers(cells, CELL);
    const stays = new Set([...zoneCells, ...[...cells].filter((k) => !solid.has(k))]);
    const attempt = (from: Set<string>, some: string[]): { cells: Set<string>; outline: Point[] } | { why: string } => {
      let next = new Set(from);
      for (const k of some) {
        if (erase) next.delete(k);
        else next.add(k);
      }
      if (!erase) {
        const closed = holesIn(next, CELL);
        const there = peers(c).filter((r) => closed.some((k) => inside(cornersOf(r), middleOfCell(k))));
        if (there.length > 0) return { why: `Would close in ${nameList(there.map((r) => r.name))}` };
        if (closed.some((k) => !paintable(c, k))) return { why: `Keep it inside ${c.parent?.name ?? "its room"}` };
        for (const k of closed) next.add(k);
      }
      if (erase) {
        const piece = pieceToKeep(withoutSlivers(next, CELL, stays), CELL, zoneCells);
        if (!piece) {
          const zoneNames = nameList(zonesOf(c.id).map((z) => z.name));
          return { why: zoneCells.size > 0 ? `Would cut ${zoneNames} apart` : `Can't take all of ${area.name}` };
        }
        next = piece;
      }
      const outline = outlineOfCells(next, CELL);
      if (!outline) {
        if (!erase && (pieceToKeep(next, CELL)?.size ?? 0) < next.size) return { why: `Not touching ${area.name}` };
        return { why: erase ? HOLE : "Would only touch at a corner" };
      }
      const found = check(area, outline);
      if (found.blocked.length > 0) return { why: `Overlaps ${nameList(found.blocked.map((r) => r.name))}` };
      if (found.outside) return { why: `Keep it inside ${c.parent?.name ?? "its room"}` };
      if (found.strays.length > 0) return { why: `${nameList(found.strays.map((z) => z.name))} wouldn't fit` };
      if (found.crossed) return { why: "Walls would cross" };
      return { cells: next, outline };
    };
    const whole = attempt(cells, want);
    if ("cells" in whole) return { ...whole, left: [], why: null };
    let now = cells;
    let outline: Point[] | null = null;
    let left = want;
    let progress = true;
    while (progress && left.length > 0) {
      progress = false;
      for (const k of left) {
        if (now.has(k) !== erase) continue;
        const one = attempt(now, [k]);
        if ("cells" in one) [now, outline, progress] = [one.cells, one.outline, true];
      }
      left = left.filter((k) => now.has(k) === erase);
    }
    return { cells: now, outline, left, why: outline ? null : whole.why };
  }

  /**
   * The brush put down at a point. Squares it went over earlier that
   * couldn't change then are tried again once something has: so a stroke
   * from the middle of a room out to a wall takes all it went over.
   */
  function stamp(d: RoomDrag, p: Point) {
    const paint = d.paint;
    if (!paint) return;
    const corner = brushAt(p);
    const done = painted(d, paint.cells, brushCells(corner.x, corner.y, BRUSH, CELL), paint.erase);
    paint.why = done.why;
    for (const k of done.left) paint.pending.add(k);
    if (!done.outline) return;
    let { cells, outline } = done;
    if (paint.pending.size > 0) {
      const again = painted(d, cells, [...paint.pending], paint.erase);
      paint.pending = new Set(again.left);
      if (again.outline) [cells, outline] = [again.cells, again.outline];
    }
    paint.cells = cells;
    d.corners = outline;
  }

  /** The brush dragged from where it was to `to`, put down every half square on the way. */
  function paintTo(d: RoomDrag, to: Point) {
    const paint = d.paint!;
    const from = paint.last;
    const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / (CELL / 2)));
    for (let i = 1; i <= steps; i++) stamp(d, { x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps });
    paint.last = to;
  }

  /** The brush under the pointer while painting, and whether it takes floor away. */
  let brush = $state<{ at: Point; erase: boolean } | null>(null);
  const brushing = $derived(editing && painting && settled && !!areaOf(selected));
  /** Why the brush can't do anything where it is: as it's dragged, or if it were pressed there. */
  const brushWhy = $derived.by(() => {
    if (!brushing || !brush) return null;
    // A stroke started in the middle of a room takes it all once it gets to a wall.
    if (drag?.kind === "room" && drag.paint) return drag.paint.why === HOLE ? "Keep going to a wall" : drag.paint.why;
    const area = areaOf(selected);
    if (!area) return null;
    const keys = brushCells(brush.at.x, brush.at.y, BRUSH, CELL);
    return painted(canvasOf(area), cellsOf(cornersOf(area), CELL), keys, brush.erase).why;
  });
  function hover(event: PointerEvent) {
    brush = brushing && !turning ? { at: brushAt(toPlan(event)), erase: erasing !== event.altKey } : null;
  }
  /** Alt pressed or let go turns the brush over without the pointer moving. */
  function altKey(event: KeyboardEvent) {
    if (event.key === "Alt" && brush) brush = { ...brush, erase: erasing !== (event.type === "keydown") };
  }

  /** Where a dragged room's corners are drawn: right under the pointer. */
  function drawnCorners(d: RoomDrag): Point[] {
    if (d.grip || d.paint) return d.corners;
    if (d.handle) return rectCorners(d.rect);
    return translate(d.fromCorners, d.rect.x - d.from.x, d.rect.y - d.from.y);
  }

  /** Where they land when let go. */
  function landingCorners(d: RoomDrag): Point[] {
    if (d.paint) return d.corners;
    if (d.grip) return withoutFolds(reshaped(d, d.dx, d.dy, (p) => cornerLanding(d, p)).corners);
    const r = landing(d);
    return d.handle ? rectCorners(r) : translate(d.fromCorners, r.x - d.from.x, r.y - d.from.y);
  }

  function grabHandle(event: PointerEvent, grip: Grip) {
    const room = areaOf(selected);
    if (!room || event.button !== 0 || !svg) return;
    event.stopPropagation();
    // A rectangle's walls and corners resize it as before, through the
    // guides and the magnet. A corner let free moves on its own.
    const free = freeCorners !== event.altKey;
    const plain = !room.outline;
    const handle = !plain ? null : "wall" in grip ? RECT_WALLS[grip.wall] : free ? null : RECT_CORNERS[grip.corner];
    drag = handle ? roomDrag(room, handle, null, false, toPlan(event)) : roomDrag(room, null, grip, !free, toPlan(event));
    pickedCorner = "corner" in grip ? grip.corner : null;
    svg.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function pull(event: PointerEvent) {
    if (turning) return turn(event);
    if (!drag) return hover(event);
    const at = toPlan(event);
    if (drag.kind === "room" && drag.paint) {
      hover(event);
      drag.paint.travel = Math.max(drag.paint.travel, Math.hypot(at.x - drag.start.x, at.y - drag.start.y) / unit);
      // Alt held or let go mid-stroke turns the brush over from there on.
      const erase = erasing !== event.altKey;
      if (erase !== drag.paint.erase) Object.assign(drag.paint, { erase, pending: new Set<string>(), why: null });
      return paintTo(drag, at);
    }
    if (drag.kind === "room") freeOrSquare(drag, event.altKey);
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
        const near = neighbours(drag);
        drag.pull = magnet(drag.rect, dragged(drag, dx, dy), near, drag.id, MAGNET * unit, movingEdges(drag.handle));
      }
      const area = areaOf(drag.id);
      if (area) Object.assign(drag, check(area, landingCorners(drag)));
    } else {
      drag.point = clampToRoom({ x: drag.from.x + dx, y: drag.from.y + dy }, drag.room);
    }
  }

  /** A dragged corner let free or kept square, as Alt is held or let go. */
  function freeOrSquare(d: RoomDrag, alt: boolean) {
    const corner = d.grip && "corner" in d.grip ? d.grip.corner : d.handle ? RECT_CORNERS.indexOf(d.handle) : -1;
    if (corner < 0) return;
    const free = freeCorners !== alt;
    if (areaOf(d.id)?.outline) d.square = !free;
    else if (free && d.handle) Object.assign(d, { handle: null, grip: { corner }, square: false, corners: d.fromCorners });
    else if (!free && d.grip) Object.assign(d, { handle: RECT_CORNERS[corner], grip: null, rect: d.from });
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
    if (done.kind === "room" && done.paint?.other && done.paint.travel < 3 && unchanged(done.corners, done.fromCorners)) {
      onselect?.(done.paint.other);
      return;
    }
    if (done.kind === "room") {
      const reshape = !!done.handle || !!done.grip || !!done.paint;
      if (stuck(done)) {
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
    const found = check(room, corners);
    if (found.crossed || found.outside || found.blocked.length > 0 || found.strays.length > 0) return false;
    save(room.id, corners);
    return true;
  }

  /**
   * Gives a room or zone new corners, like a shape to start from. Null when
   * that's done, or why it can't be: walls that cross, a room overlapped,
   * zones that wouldn't fit, or a zone sticking out of its room.
   */
  export function reshapeTo(id: string, to: Point[]): string | null {
    const area = areaOf(id);
    if (!area) return null;
    const corners = withoutFolds(to);
    const found = check(area, corners);
    const parent = "roomId" in area ? (rooms.find((r) => r.id === area.roomId) ?? null) : null;
    const d = { ...roomDrag(area, null, null, false, corners[0]), ...found, parent };
    if (stuck(d)) return warning(d);
    save(id, corners);
    pickedCorner = null;
    return null;
  }

  const ARROWS: Record<string, [number, number]> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
  };

  /**
   * Arrow keys move the selected room; with Shift they resize a rectangle.
   * With a corner picked, they move the corner with its walls kept square
   * (with Alt, or with free corners, the corner on its own).
   */
  function nudge(event: KeyboardEvent) {
    const arrow = ARROWS[event.key];
    if (!editing || !selected || !arrow || drag || event.defaultPrevented) return;
    const target = event.target as HTMLElement;
    if (target.closest("input, textarea, select, [contenteditable]")) return;
    const room = areaOf(selected);
    if (!room) return;
    event.preventDefault();
    const [dx, dy] = [arrow[0] * SNAP, arrow[1] * SNAP];
    const corners = cornersOf(room);
    if (pickedCorner !== null && pickedCorner < corners.length) {
      const at = corners[pickedCorner];
      reshape(
        room,
        freeCorners !== event.altKey
          ? moveCorner(corners, pickedCorner, { x: at.x + dx, y: at.y + dy })
          : moveCornerSquare(corners, pickedCorner, dx, dy),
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
    const room = areaOf(selected);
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
    const room = areaOf(selected);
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
    const room = settled && !painting ? [...shown, ...shownZones].find((r) => r.id === selected) : undefined;
    if (!room) return null;
    const floor = floorOf({ rect: room.rect, outline: room.outline ?? null }, INSET);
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
    if (drag?.kind !== "room" || !drag.moved || drag.grip || drag.paint || stuck(drag)) return [];
    return guidesFor(landing(drag), neighbours(drag), drag.id, movingEdges(drag.handle));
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

  /** A pattern tile with its dot on the grid's points. */
  const dotGrid = { x: -DOT.pitch / 2, y: -DOT.pitch / 2, width: DOT.pitch, height: DOT.pitch };

  const tinted = $derived(rooms.flatMap((room) => (roomHue(room.color) ? [{ id: room.id, hue: roomHue(room.color)! }] : [])));
</script>

<svelte:window
  onkeydown={(event) => {
    altKey(event);
    nudge(event);
  }}
  onkeyup={altKey}
  onkeydowncapture={cornerKeys}
/>

<div class="house" class:editing class:focused={!!focusRoom && !editing} bind:clientWidth={width} bind:clientHeight={height}>
  {#if width > 0}
    <!-- Room names below are the keyboard-reachable controls; clicking a tile is a shortcut. -->
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <svg
      class="drawing"
      bind:this={svg}
      viewBox="{box.x} {box.y} {box.w} {box.h}"
      aria-hidden="true"
      class:interactive={!!onpick || editing}
      class:dragging={!!drag?.moved}
      class:turning={!!turning?.moved}
      class:painting={brushing}
      class:cant={brushing && !!brushWhy}
      onclick={pick}
      onpointerdown={grab}
      onpointermove={pull}
      onpointerup={drop}
      onpointercancel={drop}
      onpointerleave={() => {
        brush = null;
        pointed = null;
      }}
      onpointerover={(event) => {
        if (callouts) pointed = (event.target as Element).closest("[data-room]")?.getAttribute("data-room") ?? null;
      }}
      ondblclick={(event) => {
        if (editing) addCornerAt(event);
        else if (!(event.target as Element).closest("[data-room]")) app.resetOrbit();
      }}
    >
      <defs>
        <pattern id="dots-{uid}" {...dotGrid} patternUnits="userSpaceOnUse">
          <circle class="tile-dot" cx={DOT.pitch / 2} cy={DOT.pitch / 2} r={DOT.r} />
        </pattern>
        <pattern id="dots-on-{uid}" {...dotGrid} patternUnits="userSpaceOnUse">
          <circle class="tile-dot on" cx={DOT.pitch / 2} cy={DOT.pitch / 2} r={DOT.r} />
        </pattern>
        <pattern id="dots-bad-{uid}" {...dotGrid} patternUnits="userSpaceOnUse">
          <circle class="tile-dot bad" cx={DOT.pitch / 2} cy={DOT.pitch / 2} r={DOT.r} />
        </pattern>
        <pattern id="dots-hit-{uid}" {...dotGrid} patternUnits="userSpaceOnUse">
          <circle class="tile-dot hit" cx={DOT.pitch / 2} cy={DOT.pitch / 2} r={DOT.r} />
        </pattern>
        <!-- Coloured rooms get dots of their own colour, mixed into the theme's. -->
        {#each tinted as room (room.id)}
          <pattern id="dots-{room.id}-{uid}" {...dotGrid} patternUnits="userSpaceOnUse">
            <circle cx={DOT.pitch / 2} cy={DOT.pitch / 2} r={DOT.r} style:fill="color-mix(in oklab, {room.hue} 45%, var(--tile))" />
          </pattern>
          <pattern id="dots-on-{room.id}-{uid}" {...dotGrid} patternUnits="userSpaceOnUse">
            <circle cx={DOT.pitch / 2} cy={DOT.pitch / 2} r={DOT.r} style:fill={room.hue} />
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
            <rect class="dots" x={t.x} y={t.y} width={t.w} height={t.h} rx="2" fill="url(#dots-on-{uid})" />
            <rect
              class="edge"
              x={t.x}
              y={t.y}
              width={t.w}
              height={t.h}
              stroke-width={2 * unit}
              stroke-dasharray="0 {6 * unit}"
            />
          </g>
        </g>
      {/if}

      {#each ordered as room (room.id)}
        {@const t = tile(room)}
        {@const up = isUp(room.id)}
        {@const lit = editing ? room.id === selected : raised.includes(room.id)}
        {@const bad = drag?.kind === "room" && drag.id === room.id && stuck(drag)}
        {@const hit = drag?.kind === "room" && drag.blocked.some((r) => r.id === room.id)}
        {@const hue = roomHue(room.color)}
        {@const dots = `url(#${bad ? "dots-bad" : hit ? "dots-hit" : lit ? "dots-on" : "dots"}${hue && !bad && !hit ? `-${room.id}` : ""}-${uid})`}
        {@const roomZones = shownZones.filter((z) => z.roomId === room.id)}
        <g
          class="room"
          class:up
          class:lit
          class:bad
          class:hit
          class:tinted={!!hue}
          class:dim={!editing && !!focusRoom && focusRoom !== room.id}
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
            <!-- Its zones are darker panels of its floor, split off by leaving
                 out the row of dots along their walls. -->
            <g transform={view.matrix(0)}>
              {#if roomZones.length > 0}
                <clipPath id="floor-{room.id}-{uid}">
                  {#if t.box}
                    <rect x={t.box.x} y={t.box.y} width={t.box.w} height={t.box.h} rx="2" />
                  {:else}
                    <polygon points={t.floor} />
                  {/if}
                </clipPath>
              {/if}
              {#if t.box}
                <rect class="top" x={t.box.x} y={t.box.y} width={t.box.w} height={t.box.h} rx="2" />
              {:else}
                <polygon class="top" points={t.floor} />
              {/if}
              {#each roomZones as zone (zone.id)}
                <polygon
                  class="zone-panel"
                  class:lit={editing ? zone.id === selected : raised.includes(zone.id)}
                  class:bad={drag?.kind === "room" && drag.id === zone.id && stuck(drag)}
                  points={pointList(floorOf(zone))}
                />
              {/each}
              {#if t.box}
                <rect x={t.box.x} y={t.box.y} width={t.box.w} height={t.box.h} rx="2" fill={dots} />
              {:else}
                <polygon points={t.floor} fill={dots} />
              {/if}
              {#if roomZones.length > 0}
                <!-- The dots along a zone's walls are covered by a band of
                     the floor, kept on the floor. (A mask left them out, but
                     redrew the floor off screen on every frame the house moved.) -->
                <g clip-path="url(#floor-{room.id}-{uid})">
                  {#each roomZones as zone (zone.id)}
                    <path class="top seam" d={seamOf(zone.corners)} />
                  {/each}
                </g>
              {/if}
            </g>
            <!-- Over them, what picks a zone, and its dots lit when it's picked. -->
            {#each roomZones as zone (zone.id)}
              {@const zoneLit = editing ? zone.id === selected : raised.includes(zone.id)}
              {@const zoneBad = drag?.kind === "room" && drag.id === zone.id && stuck(drag)}
              {@const zoneHit = drag?.kind === "room" && drag.blocked.some((r) => r.id === zone.id)}
              <g class="zone" transform={view.matrix(0)} data-zone={editing ? zone.id : undefined}>
                <polygon
                  class="zone-floor"
                  points={pointList(floorOf(zone))}
                  fill={zoneLit || zoneBad || zoneHit
                    ? `url(#${zoneBad ? "dots-bad" : zoneHit ? "dots-hit" : "dots-on"}-${uid})`
                    : "transparent"}
                />
              </g>
            {/each}
            {#each placedPins.filter((p) => p.roomId === room.id) as pin (pin.id)}
              {@const [px, py] = view.project(pin.x, pin.y, 0)}
              <g
                class="pin-mark"
                class:on={pin.on || (editing && (room.id === selected || (!!pin.zoneId && pin.zoneId === selected)))}
                data-pin={editing ? pin.id : undefined}
              >
                <circle class="halo" cx={px} cy={py} r={(editing ? 12 : 10) * unit} />
                <circle class="pin" cx={px} cy={py} r={5 * unit} />
              </g>
            {/each}
            <!-- Where its callouts start: rings on the floor, shown with them. -->
            {#each rings.filter((r) => r.roomId === room.id) as r (r.key)}
              <g class="mark" class:shown={r.shown} class:lit={r.lit} style:--turn={r.turn} transform={view.matrix(0)}>
                {#if r.lit}
                  <circle class="mark-ping" cx={r.at.x} cy={r.at.y} r={9 * unit} vector-effect="non-scaling-stroke" />
                {/if}
                <circle class="mark-ring" cx={r.at.x} cy={r.at.y} r={9 * unit} pathLength="100" vector-effect="non-scaling-stroke" />
                <circle class="mark-dot" cx={r.at.x} cy={r.at.y} r={2.4 * unit} />
              </g>
            {/each}
          </g>
        </g>
      {/each}

      {#if spot}
        <!-- Crosshairs along the plan through the spot being pointed out, at
             its room's height, and a ping on it. -->
        {@const z = lift(spot.roomId)}
        {@const reach = Math.max(whole.w, whole.h) * 3}
        {@const [ax, ay] = view.project(spot.x - reach, spot.y, z)}
        {@const [bx, by] = view.project(spot.x + reach, spot.y, z)}
        {@const [cx, cy] = view.project(spot.x, spot.y - reach, z)}
        {@const [dx, dy] = view.project(spot.x, spot.y + reach, z)}
        {@const [px, py] = view.project(spot.x, spot.y, z)}
        <g class="locator" class:landed>
          <line x1={ax} y1={ay} x2={bx} y2={by} stroke-width={unit} stroke-dasharray="{4 * unit} {4 * unit}" />
          <line x1={cx} y1={cy} x2={dx} y2={dy} stroke-width={unit} stroke-dasharray="{4 * unit} {4 * unit}" />
          <circle class="ping" cx={px} cy={py} r={9 * unit} stroke-width={2 * unit} />
          {#if !placedPins.some((pin) => pin.x === spot.x && pin.y === spot.y)}
            <circle class="spot" cx={px} cy={py} r={4 * unit} />
          {/if}
        </g>
      {/if}


      {#if guides.length > 0}
        <g class="guides" transform={view.matrix(0)}>
          {#each guides as g, n (n)}
            <line class={g.kind} {...guideLine(g)} {...dotted(g)} stroke-width={(g.kind === "wall" ? 3.2 : 2) * unit} />
          {/each}
        </g>
      {/if}
    </svg>

    {#if callouts}
      <svg class="leaders" aria-hidden="true">
        {#each railsNow as c (c.key)}
          <g
            class="leader"
            class:lit={c.lit}
            class:hot={pointed === c.key}
            class:shown={c.shown}
            class:dim={c.dim}
            style:--turn={c.turn}
          >
            <polyline points={c.line} pathLength="1" />
            <circle cx={c.x} cy={c.y} r="2" />
          </g>
        {/each}
      </svg>
      {#each railsNow as c (c.key)}
        {#if onpick && c.isRoom}
          <button
            class="callout coded"
            class:left={c.side < 0}
            class:lit={c.lit}
            class:hot={pointed === c.key}
            class:shown={c.shown}
            style:left="{c.x + c.side * RAIL_GAP}px"
            style:top="{c.y}px"
            style:max-width="{railMost - RAIL_EDGE - RAIL_GAP}px"
            style:--morph-name="room-{c.key}"
            aria-pressed={focusRoom ? focusRoom === c.key : c.lit}
            bind:offsetWidth={null, (w) => w && railWidths[c.key] !== w && (railWidths[c.key] = w)}
            onpointerenter={() => (pointed = c.key)}
            onpointerleave={() => (pointed = null)}
            onfocus={() => (pointed = c.key)}
            onblur={() => (pointed = null)}
            onclick={() => onpick(c.key)}
            ><span class="code">{c.code}</span><span class="label">{c.name}</span></button
          >
        {:else}
          <span
            class="callout"
            class:coded={!!c.code}
            class:left={c.side < 0}
            class:lit={c.lit}
            class:path={c.path}
            class:dim={c.dim}
            class:shown={c.shown}
            style:left="{c.x + c.side * RAIL_GAP}px"
            style:top="{c.y}px"
            style:max-width="{railMost - RAIL_EDGE - RAIL_GAP}px"
            style:--morph-name={c.isRoom ? `room-${c.key}` : undefined}
            style:--turn={c.turn}
            aria-hidden={!c.shown}
            bind:offsetWidth={null, (w) => w && railWidths[c.key] !== w && (railWidths[c.key] = w)}
            >{#if c.code}<span class="code">{c.code}</span>{/if}<span class="label">{c.name}</span>{#if c.note}<span
                class="note">{c.note}</span
              >{/if}</span
          >
        {/if}
      {/each}
    {/if}

    {#if brushing && brush}
      <!-- The brush: the squares a press would add or take away, over the names so they never hide it. -->
      <svg class="brush-layer" viewBox="{box.x} {box.y} {box.w} {box.h}" aria-hidden="true">
        <g class="brush" class:erase={brush.erase} class:cant={!!brushWhy} transform={view.matrix(0)}>
          <rect
            x={brush.at.x}
            y={brush.at.y}
            width={BRUSH}
            height={BRUSH}
            stroke-width={2 * unit}
            stroke-dasharray="0 {5 * unit}"
          />
        </g>
      </svg>
    {/if}
    {#if brushing && brush && brushWhy}
      <!-- Why the brush can't add or take floor where it is: under it, or over it near the bottom. -->
      {@const below = screen(brush.at.x + BRUSH / 2, brush.at.y + BRUSH)}
      {@const above = screen(brush.at.x + BRUSH / 2, brush.at.y)}
      <span class="brush-why" style:left="{below.left}px" style:top="{below.top + 40 > height ? above.top - 32 : below.top + 8}px"
        >{brushWhy}</span
      >
    {/if}

    {#each callouts ? [] : visibleLabels as room (room.id)}
      {@const at = labelAt(room)}
      {@const up = editing ? room.id === selected : raised.includes(room.id)}
      {@const spot = spotOf(`room:${room.id}`)}
      {#if onpick && !editing}
        <button
          class="name"
          class:up
          class:dim={!!focusRoom && focusRoom !== room.id}
          class:tucked={spot.hidden}
          style:left="{at.left}px"
          style:top="{at.top}px"
          style:translate="{spot.dx}px {spot.dy}px"
          style:--morph-name="room-{room.id}"
          aria-pressed={focusRoom ? focusRoom === room.id : up}
          bind:offsetWidth={null, measured(`room:${room.id}`)}
          onclick={() => onpick(room.id)}>{room.name}</button
        >
      {:else}
        {@const held = drag?.kind === "room" && drag.id === room.id ? drag : null}
        {@const warn = !!held && stuck(held)}
        {@const spot = editing ? nameAt(room, warn) : { ...at, turned: false }}
        {@const aside = editing ? NO_SPOT : spotOf(`room:${room.id}`)}
        <span
          class="name"
          class:up
          class:bad={warn}
          class:still={editing}
          class:turned={spot.turned}
          class:tucked={aside.hidden}
          style:left="{spot.left}px"
          style:top="{spot.top}px"
          style:translate={editing ? undefined : `${aside.dx}px ${aside.dy}px`}
          style:--morph-name="room-{room.id}"
          bind:offsetWidth={
            null,
            (w) => {
              if (w && !warn) nameWidths[room.id] = w;
              if (!editing) measured(`room:${room.id}`)(w);
            }
          }>{held && warn ? warning(held) : room.name}</span
        >
      {/if}
    {/each}

    {#each visibleZones as zone (zone.id)}
      {@const held = drag?.kind === "room" && drag.id === zone.id ? drag : null}
      {@const warn = !!held && stuck(held)}
      {@const on = editing ? zone.id === selected : raised.includes(zone.id)}
      {@const at = zoneNameAt(zone)}
      {@const aside = spotOf(`zone:${zone.id}`)}
      {#if onzonepick && !editing}
        <button
          class="zone-name"
          class:on
          class:tucked={aside.hidden}
          style:left="{at.left}px"
          style:top="{at.top}px"
          style:translate="{aside.dx}px {aside.dy}px"
          aria-pressed={on}
          bind:offsetWidth={null, measured(`zone:${zone.id}`)}
          onclick={() => onzonepick(zone.id)}>{zone.name}</button
        >
      {:else}
        <span
          class="zone-name still"
          class:on
          class:bad={warn}
          class:corner={at.corner}
          class:tucked={aside.hidden}
          style:left="{at.left}px"
          style:top="{at.top}px"
          style:translate="{aside.dx}px {aside.dy}px"
          bind:offsetWidth={null, (w) => !warn && measured(`zone:${zone.id}`)(w)}
          >{held && warn ? warning(held) : zone.name}</span
        >
      {/if}
    {/each}

    {#if spot && !closeUp}
      {@const at = screen(spot.x, spot.y, lift(spot.roomId))}
      <span
        class="locate-tag mono"
        class:landed
        style:left="{at.left + TAG.dx}px"
        style:top="{at.top + TAG.dy}px"
        bind:offsetWidth={null, measured("locate")}>{spot.tag ?? `X ${Math.round(spot.x)} · Y ${Math.round(spot.y)}`}</span
      >
    {/if}

    {#each pinLabels as pin (pin.id)}
      {@const at = screen(pin.x, pin.y, lift(pin.roomId))}
      {@const aside = spotOf(`pin:${pin.id}`)}
      {#if onpinpick && !editing}
        <button
          class="pin-name"
          class:on={pin.on}
          class:tucked={aside.hidden}
          aria-pressed={!!pin.on}
          style:left="{at.left}px"
          style:top="{at.top}px"
          style:translate="{aside.dx}px {aside.dy}px"
          bind:offsetWidth={null, measured(`pin:${pin.id}`)}
          onclick={() => onpinpick(pin.id)}>{pin.name}</button
        >
      {:else if pin.href && !editing}
        <a
          class="pin-name"
          class:tucked={aside.hidden}
          href={pin.href}
          style:left="{at.left}px"
          style:top="{at.top}px"
          style:translate="{aside.dx}px {aside.dy}px"
          bind:offsetWidth={null, measured(`pin:${pin.id}`)}>{pin.name}</a
        >
      {:else}
        <span
          class="pin-name still"
          style:left="{at.left}px"
          style:top="{at.top}px"
          style:translate="{aside.dx}px {aside.dy}px"
          bind:offsetWidth={null, measured(`pin:${pin.id}`)}>{pin.name}</span
        >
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
  /* The brush is dotted round, like the guides: the accent paints, red takes away. */
  .brush rect {
    fill: var(--accent);
    fill-opacity: 0.16;
    stroke: var(--accent);
    stroke-linecap: round;
    pointer-events: none;
  }
  .brush.erase rect {
    fill: var(--danger);
    stroke: var(--danger);
  }
  /* Grey where it can't do anything, with why under it. */
  .brush.cant rect {
    fill: var(--muted);
    fill-opacity: 0.3;
    stroke: var(--muted);
  }
  .brush-layer {
    z-index: 4;
    pointer-events: none;
  }
  .brush-why {
    position: absolute;
    z-index: 5;
    transform: translateX(-50%);
    height: 24px;
    padding: 0 8px;
    display: flex;
    align-items: center;
    border-radius: var(--radius-s);
    background: var(--surface-3);
    color: var(--text-strong);
    font-size: 12px;
    font-weight: 500;
    white-space: nowrap;
    pointer-events: none;
  }
  .house {
    position: relative;
    width: 100%;
    height: 100%;
    overflow: hidden;
  }

  /* Up close, the rooms around the one in focus fade out at the edges
     (their names, out at the sides, don't). */
  .house.focused > svg.drawing {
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

  .editing svg.painting,
  .editing svg.painting .room {
    cursor: crosshair;
  }

  .editing svg.painting.cant,
  .editing svg.painting.cant .room {
    cursor: not-allowed;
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

  /* Floor over the dots along a zone's walls: a .top, so it's the floor's colour in every state. */
  .seam {
    fill-rule: evenodd;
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

  /* The spot being pointed out: hidden while the camera moves, so the
     crosshairs don't swing about, then faded in where it landed. */
  .locator,
  .locate-tag {
    opacity: 0;
    pointer-events: none;
    transition: opacity 120ms ease-out;
  }

  .locator.landed,
  .locate-tag.landed {
    opacity: 1;
    transition-duration: 450ms;
  }

  .locator line {
    stroke: color-mix(in srgb, var(--accent) 50%, transparent);
  }

  .locator .spot {
    fill: var(--accent);
  }

  /* It pings a few times once the camera lands, then stops: a ping that
     never ends redraws the whole house on every frame. */
  .locator .ping {
    fill: none;
    stroke: var(--accent);
    transform-box: fill-box;
    transform-origin: center;
    opacity: 0;
  }

  .locator.landed .ping {
    animation: ping 1.6s cubic-bezier(0, 0, 0.2, 1) 3;
  }

  @keyframes ping {
    from {
      transform: scale(1);
      opacity: 0.9;
    }
    to {
      transform: scale(3.4);
      opacity: 0;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .locator .ping,
    .locator.landed .ping {
      animation: none;
      opacity: 0.6;
    }
  }

  .locate-tag {
    position: absolute;
    padding: 2px 6px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--bg) 80%, transparent);
    color: var(--accent);
    font-size: 11px;
    letter-spacing: 0.06em;
    white-space: nowrap;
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

  /* A name that steps aside for another eases there; one with nowhere clear to go fades out. */
  .house:not(.editing) :is(.name, .zone-name, .pin-name) {
    transition-property: opacity, background, translate, visibility;
    transition-duration: 0.4s, 0.2s, 0.25s, 0.25s;
    transition-timing-function: ease;
  }

  .tucked {
    opacity: 0;
    visibility: hidden;
  }

  /* When the house moves to another screen (see motion.ts), each room's name
     moves on its own, so it keeps its size while the floor grows or shrinks. */
  :global([data-morph="house"]) :is(.name, .callout) {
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

  /* The spot for the next room: a room still to come, drawn in the accent
     with a dotted edge so it stands out from the rooms, lit while one is
     being named for it, and out of the way while rooms are dragged. */
  .spare {
    pointer-events: none;
    transition: opacity 0.2s ease;
  }

  .spare .top {
    fill: var(--accent-floor);
    fill-opacity: 0.25;
    transition: fill-opacity 0.2s ease;
  }

  .spare .dots {
    opacity: 0.4;
    transition: opacity 0.2s ease;
  }

  .spare .edge {
    fill: none;
    stroke: var(--accent);
    stroke-linecap: round;
  }

  .spare.lit .top {
    fill-opacity: 1;
  }

  .spare.lit .dots {
    opacity: 1;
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

  /*
   * Callouts: a ring on the room's floor, a thin line out to the side, and
   * the room's number and name in mono capitals at its end. A line draws
   * itself out from the ring when its callout shows, and the name types in
   * after it; both go back when it hides.
   */
  .mark {
    pointer-events: none;
    opacity: 0;
    transition: opacity 0.2s ease;
  }

  /* Up close on a spot, callouts show one after another (--turn), the way down first. */
  .mark.shown {
    opacity: 1;
    transition-delay: calc(var(--turn, 0) * 90ms);
  }

  .mark.lit .mark-ring {
    stroke: var(--text-strong);
  }

  .mark.lit .mark-dot {
    fill: var(--text-strong);
  }

  .mark-ring {
    fill: none;
    stroke: var(--muted);
    stroke-width: 1.2;
    /* Four arcs, like a sight. */
    stroke-dasharray: 19 6;
    stroke-dashoffset: 9;
  }

  .mark-dot {
    fill: var(--text-2);
  }

  /* On a lit floor, drawn in the strongest text colour, and pinging. */
  .room.lit .mark-ring {
    stroke: var(--text-strong);
  }

  .room.lit .mark-dot {
    fill: var(--text-strong);
  }

  .mark-ping {
    fill: none;
    stroke: var(--text-strong);
    stroke-width: 1.2;
    transform-box: fill-box;
    transform-origin: center;
    opacity: 0;
    /* A few times, then still (see .locator .ping). */
    animation: ping 2s ease-out 3;
  }

  @media (prefers-reduced-motion: reduce) {
    .mark-ping {
      animation: none;
    }
  }

  .leaders {
    pointer-events: none;
    overflow: visible;
  }

  .leader polyline {
    fill: none;
    stroke: color-mix(in srgb, var(--faint) 75%, transparent);
    stroke-width: 1;
    stroke-dasharray: 1 1;
    stroke-dashoffset: 1;
    opacity: 0;
    transition:
      stroke 0.2s ease,
      stroke-dashoffset 0.25s ease,
      opacity 0s linear 0.25s;
  }

  .leader circle {
    fill: var(--faint);
    opacity: 0;
    transition: opacity 0.15s ease;
  }

  .leader.shown polyline {
    stroke-dashoffset: 0;
    opacity: 1;
    transition:
      stroke 0.2s ease,
      stroke-dashoffset 0.35s cubic-bezier(0.3, 0.7, 0.3, 1) calc(var(--turn, 0) * 90ms);
    animation: draw-out 0.5s cubic-bezier(0.3, 0.7, 0.3, 1) calc(var(--turn, 0) * 90ms) backwards;
  }

  .leader.shown circle {
    opacity: 1;
    transition-delay: calc(0.25s + var(--turn, 0) * 90ms);
  }

  /* Up close, what isn't on the way to the spot is quieter. */
  .leader.dim polyline {
    stroke: color-mix(in srgb, var(--faint) 45%, transparent);
  }

  @keyframes draw-out {
    from {
      stroke-dashoffset: 1;
    }
  }

  .leader.hot polyline {
    stroke: var(--text-2);
  }

  .leader.lit polyline {
    stroke: var(--accent);
  }

  .leader.lit circle {
    fill: var(--accent);
  }

  /* The name sits on a row as tall as the leader's end is high above it,
     so the line meets its middle; a note takes a row under it. */
  .callout {
    position: absolute;
    z-index: 1;
    display: grid;
    grid-template-rows: 20px;
    grid-template-columns: auto;
    align-items: center;
    column-gap: 10px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--text-2);
    font-family: var(--mono);
    font-size: 11px;
    font-weight: 500;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    white-space: nowrap;
    text-shadow:
      0 0 3px var(--bg),
      0 0 6px var(--bg);
    transform: translateY(-10px);
    /* Hidden, it's typed out of sight to the right; shown, it types in. */
    clip-path: inset(-4px 100% -4px -4px);
    pointer-events: none;
    transition:
      color 0.2s ease,
      clip-path 0.2s steps(6, end);
  }

  .callout.shown {
    clip-path: inset(-4px -4px -4px -4px);
    pointer-events: auto;
    animation: type-in 0.4s steps(10, end) calc(0.2s + var(--turn, 0) * 90ms) both;
  }

  @keyframes type-in {
    from {
      clip-path: inset(-4px 100% -4px -4px);
    }
  }

  /* In the left column it hangs from its line's end, number nearest the line. */
  .callout.left {
    transform: translate(-100%, -10px);
  }

  .callout.coded {
    grid-template-columns: auto auto;
  }

  .callout .code,
  .callout .label {
    grid-row: 1;
  }

  /* A room's number sits nearest its line. */
  .callout.left .code {
    grid-column: 2;
  }

  .callout.left .label {
    grid-column: 1;
    justify-self: end;
  }

  /* The spot's place on the plan, on a line under the name of what's there,
     against the leader's end. */
  .callout .note {
    grid-row: 2;
    grid-column: 1 / -1;
    justify-self: start;
    margin-top: 1px;
    color: var(--faint);
    font-size: 10px;
  }

  .callout.left .note {
    justify-self: end;
  }

  .callout.lit .note {
    padding: 0 6px;
    color: var(--accent);
  }

  /* Up close, the room and zone on the way to the spot are bright, the rest quiet. */
  .callout.path {
    color: var(--text-strong);
  }

  .callout.dim {
    color: var(--muted);
  }

  .callout .code {
    flex: none;
    color: var(--faint);
    font-size: 10px;
  }

  .callout .label {
    justify-self: start;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  button.callout:hover,
  .callout.hot,
  .callout:focus-visible {
    color: var(--text-strong);
    outline: none;
  }

  /* A lit room's name is a tag in the accent, like a lit room's floor. */
  .callout.lit .code {
    color: var(--accent);
  }

  .callout.lit .label {
    padding: 2px 6px;
    border-radius: var(--radius-s);
    background: var(--accent);
    color: var(--accent-ink);
    text-shadow: none;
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

  /* Zones: darker panels of their room's floor, with no line round them.
     The row of dots along a zone's walls is covered by a band of floor (.seam). */
  .zone-panel {
    fill: var(--bg);
    fill-opacity: 0.55;
    transition:
      fill 0.2s ease,
      fill-opacity 0.2s ease;
  }

  /* A picked zone's panel takes on the accent, under its lit dots. */
  .zone-panel.lit {
    fill: var(--accent);
    fill-opacity: 0.14;
  }

  .zone-panel.bad {
    fill: var(--danger);
    fill-opacity: 0.12;
  }

  .house:not(.editing) .zone {
    pointer-events: none;
  }

  .editing .zone {
    cursor: grab;
  }

  .zone-name {
    position: absolute;
    z-index: 1;
    display: flex;
    align-items: center;
    height: 18px;
    padding: 0 6px;
    border: 0;
    border-radius: var(--radius-s);
    background: color-mix(in srgb, var(--surface-2) 88%, transparent);
    color: var(--text-2);
    font-family: var(--mono);
    font-size: 10px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    white-space: nowrap;
    transform: translate(-50%, -50%);
  }

  /* On the flat plan a zone's name is tucked into its top corner. */
  .zone-name.corner {
    transform: none;
  }

  button.zone-name:hover {
    background: var(--surface-4);
  }

  .zone-name.on,
  button.zone-name.on:hover {
    background: var(--accent);
    color: var(--accent-ink);
  }

  .zone-name.bad {
    z-index: 3;
    background: var(--danger);
    color: var(--bg);
    text-transform: none;
    font-family: inherit;
    letter-spacing: 0;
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
