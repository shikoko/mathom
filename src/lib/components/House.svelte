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
    HANDLES,
    SNAP,
    TILT_RANGE,
    atLeast,
    bounds,
    cameraBox,
    clampPoint,
    collides,
    contains,
    focusArea,
    frame,
    grow,
    guidesFor,
    lerpRect,
    magnet,
    moveRect,
    movingEdges,
    nameSpot,
    overlapping,
    points,
    projector,
    resizeRect,
    type Guide,
    type Handle,
    type Orbit,
    union,
    visibleSides,
    type RoomShape,
  } from "../plan";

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
    onmove?: (roomId: string, rect: Rect) => void;
    onpinmove?: (pinId: string, point: Point) => void;
    /** In the editor, where the next room will go, drawn as a faint tile. */
    spare?: Rect | null;
    /** Lights the spare tile up, as a room about to land there. */
    spareLit?: boolean;
    /** What sits on the spare tile, given its size on screen. */
    spareTile?: Snippet<[{ width: number; height: number }]>;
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

  interface RoomDrag {
    kind: "room";
    id: string;
    handle: Handle | null;
    from: Rect;
    /** Where the room is drawn: right under the pointer, off the grid. */
    rect: Rect;
    start: Point;
    dx: number;
    dy: number;
    moved: boolean;
    /** The rooms it would overlap if dropped now. */
    blocked: RoomShape[];
    /** How far the magnet would shift it on each axis, if at all, when let go. */
    pull: { dx: number | null; dy: number | null };
  }
  type Drag = RoomDrag | { kind: "pin"; id: string; room: Rect; from: Point; point: Point; start: Point; moved: boolean };
  let drag = $state<Drag | null>(null);

  // A dropped room eases onto the grid, or back to where it was if it
  // would have overlapped another one.
  let settling = $state<{ id: string; from: Rect; to: Rect; resize: boolean } | null>(null);
  const ease = new Tween(1, { easing: cubicOut });
  let settles = 0;
  const easedRect = (id: string) => (settling?.id === id ? lerpRect(settling.from, settling.to, ease.current) : null);

  function settle(id: string, from: Rect, to: Rect, resize: boolean, duration: number) {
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
  const sides = $derived(visibleSides(view));
  const box = $derived(frame(cameraBox(camera.current, view, LIFT, THICK), { w: width, h: height }, PAD));
  /** Plan-space units per screen pixel, for things that keep their size. */
  const unit = $derived(box.w / Math.max(width, 1));
  const settled = $derived(editing && camera.current.flat > 0.995);

  const shown = $derived(
    rooms.map((room) => {
      if (drag?.kind === "room" && drag.id === room.id) return { ...room, rect: drag.rect };
      const easing = easedRect(room.id);
      return easing ? { ...room, rect: easing } : room;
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
        if (drag.handle) return { ...pin, ...clampPoint(pin, drag.rect) };
        return { ...pin, x: pin.x + drag.rect.x - drag.from.x, y: pin.y + drag.rect.y - drag.from.y };
      }
      // The room's furniture already has its final spot; it eases in with the room.
      const easing = easedRect(pin.roomId);
      if (easing && settling) {
        if (settling.resize) return { ...pin, ...clampPoint(pin, easing) };
        return { ...pin, x: pin.x + easing.x - settling.to.x, y: pin.y + easing.y - settling.to.y };
      }
      return pin;
    }),
  );

  function tile(rect: Rect) {
    const x = rect.x + INSET;
    const y = rect.y + INSET;
    const w = Math.max(rect.w - 2 * INSET, 1);
    const h = Math.max(rect.h - 2 * INSET, 1);
    // The edge of the floor along each side, from one corner to the other.
    const edges = {
      north: [x + w, y, x, y],
      south: [x, y + h, x + w, y + h],
      east: [x + w, y + h, x + w, y],
      west: [x, y, x, y + h],
    };
    return {
      x,
      y,
      w,
      h,
      shadow: points(
        [
          [x, y, 0],
          [x + w, y, 0],
          [x + w, y + h, 0],
          [x, y + h, 0],
        ],
        view,
      ),
      // The sides of the slab facing the camera.
      sides: sides.map(({ side, shaded }) => {
        const [x1, y1, x2, y2] = edges[side];
        return {
          side,
          shaded,
          points: points(
            [
              [x1, y1, 0],
              [x2, y2, 0],
              [x2, y2, -THICK],
              [x1, y1, -THICK],
            ],
            view,
          ),
        };
      }),
    };
  }

  /** Plan point to pixels on the stage. */
  function screen(x: number, y: number, z = 0) {
    const [sx, sy] = view.project(x, y, z);
    return { left: ((sx - box.x) / box.w) * width, top: ((sy - box.y) / box.h) * height };
  }

  function labelAt(room: RoomShape) {
    return screen(room.rect.x + room.rect.w / 2, room.rect.y + room.rect.h / 2, lift(room.id) + 10);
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
    const t = tile(room.rect);
    const corner = screen(t.x, t.y);
    const width = nameWidths[room.id] ?? room.name.length * 7 + 16;
    const spot = nameSpot({ w: t.w / unit, h: t.h / unit }, { w: width, h: 24 });
    if (spot.above && room.id !== selected) return { ...labelAt(room), turned: false };
    return { left: corner.left + spot.x, top: corner.top + spot.y, turned: spot.turned };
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
      drag = { kind: "pin", id: pin.id, room: room.rect, from: pin, point: pin, start, moved: false };
    } else if (room) {
      drag = roomDrag(room.id, null, room.rect, start);
    } else {
      onselect?.(null);
      return;
    }
    if (room.id !== selected) onselect?.(room.id);
    svg.setPointerCapture(event.pointerId);
    event.preventDefault();
  }

  function roomDrag(id: string, handle: Handle | null, from: Rect, start: Point): RoomDrag {
    settling = null;
    return { kind: "room", id, handle, from, rect: from, start, dx: 0, dy: 0, moved: false, blocked: [], pull: { dx: null, dy: null } };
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

  function grabHandle(event: PointerEvent, handle: Handle) {
    const room = rooms.find((r) => r.id === selected);
    if (!room || event.button !== 0 || !svg) return;
    drag = roomDrag(room.id, handle, room.rect, toPlan(event));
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
      drag.rect = dragged(drag, dx, dy, 0);
      drag.pull = magnet(drag.rect, dragged(drag, dx, dy), rooms, drag.id, MAGNET * unit, movingEdges(drag.handle));
      drag.blocked = overlapping(landing(drag), rooms, drag.id);
    } else {
      drag.point = clampPoint({ x: drag.from.x + dx, y: drag.from.y + dy }, drag.room);
    }
  }

  function drop() {
    if (turning) return endTurn();
    const done = drag;
    drag = null;
    if (!done?.moved) return;
    if (done.kind === "room") {
      const f = done.from;
      if (done.blocked.length > 0) {
        settle(done.id, done.rect, f, !!done.handle, 320);
        return;
      }
      const r = landing(done);
      settle(done.id, done.rect, r, !!done.handle, 160);
      if (r.x !== f.x || r.y !== f.y || r.w !== f.w || r.h !== f.h) onmove?.(done.id, r);
    } else {
      onpinmove?.(done.id, done.point);
    }
  }

  const ARROWS: Record<string, [number, number]> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
  };

  /** Arrow keys move the selected room; with Shift they resize it. */
  function nudge(event: KeyboardEvent) {
    const arrow = ARROWS[event.key];
    if (!editing || !selected || !arrow || drag || event.defaultPrevented) return;
    const target = event.target as HTMLElement;
    if (target.closest("input, textarea, select, [contenteditable]")) return;
    const room = rooms.find((r) => r.id === selected);
    if (!room) return;
    event.preventDefault();
    const [dx, dy] = [arrow[0] * SNAP, arrow[1] * SNAP];
    const next = event.shiftKey ? resizeRect(room.rect, "se", dx, dy) : moveRect(room.rect, dx, dy);
    // Rooms can meet but not overlap.
    if (!collides(next, rooms, room.id)) onmove?.(room.id, next);
  }

  /** Where a handle sits on screen: on the edge of the tile as drawn. */
  function handleAt(room: Rect, handle: Handle) {
    const rect = tile(room);
    const x = rect.x + (handle.includes("w") ? 0 : handle.includes("e") ? rect.w : rect.w / 2);
    const y = rect.y + (handle.includes("n") ? 0 : handle.includes("s") ? rect.h : rect.h / 2);
    return screen(x, y);
  }

  const handleRoom = $derived(settled ? shown.find((r) => r.id === selected) : undefined);

  /** The spare tile on screen, once the plan lies flat. */
  const spareBox = $derived.by(() => {
    if (!sparing || !settled) return null;
    const t = tile(sparing);
    const at = screen(t.x, t.y);
    return { left: at.left, top: at.top, width: t.w / unit, height: t.h / unit };
  });

  /** While a room is dragged, what it will line up with where it lands; nothing while it can't land. */
  const guides = $derived.by(() => {
    if (drag?.kind !== "room" || !drag.moved || drag.blocked.length > 0) return [];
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

<svelte:window onkeydown={nudge} />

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
        if (!editing && !(event.target as Element).closest("[data-room]")) app.resetOrbit();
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
        {@const t = tile(sparing)}
        <g opacity={camera.current.flat}>
          <g class="spare" class:lit={spareLit} class:away={!!drag?.moved} transform={view.matrix(0)}>
            <rect class="top" x={t.x} y={t.y} width={t.w} height={t.h} rx="2" />
            <rect x={t.x} y={t.y} width={t.w} height={t.h} rx="2" fill="url(#{spareLit ? 'dots-on' : 'dots'}-{uid})" />
          </g>
        </g>
      {/if}

      {#each ordered as room (room.id)}
        {@const t = tile(room.rect)}
        {@const up = isUp(room.id)}
        {@const lit = up || (editing && room.id === selected)}
        {@const bad = drag?.kind === "room" && drag.id === room.id && drag.blocked.length > 0}
        {@const hit = drag?.kind === "room" && drag.blocked.some((r) => r.id === room.id)}
        {@const hue = roomHue(room.color)}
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
              {#each t.sides as face (face.side)}
                <polygon class={face.shaded ? "west" : "south"} points={face.points} />
              {/each}
            {/if}
            <g transform={view.matrix(0)}>
              <rect class="top" x={t.x} y={t.y} width={t.w} height={t.h} rx="2" />
              <rect x={t.x} y={t.y} width={t.w} height={t.h} rx="2" fill="url(#{bad ? 'dots-bad' : hit ? 'dots-hit' : lit ? 'dots-on' : 'dots'}{hue && !bad && !hit ? `-${room.id}` : ''}-{uid})"
              />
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
        {@const spot = editing ? nameAt(room, blocked.length > 0) : { ...at, turned: false }}
        <span
          class="name"
          class:up
          class:bad={blocked.length > 0}
          class:still={editing}
          class:turned={spot.turned}
          style:left="{spot.left}px"
          style:top="{spot.top}px"
          style:--morph-name="room-{room.id}"
          bind:offsetWidth={
            null,
            (w) => {
              if (w && blocked.length === 0) nameWidths[room.id] = w;
            }
          }>{blocked.length > 0 ? `Overlaps ${nameList(blocked.map((r) => r.name))}` : room.name}</span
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

    {#if handleRoom}
      {#each HANDLES as handle (handle)}
        {@const at = handleAt(handleRoom.rect, handle)}
        <div
          class="handle {handle}"
          class:active={drag?.kind === "room" && drag.handle === handle}
          style:left="{at.left}px"
          style:top="{at.top}px"
          onpointerdown={(event) => grabHandle(event, handle)}
          aria-hidden="true"
        ></div>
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
    fill: rgba(0, 0, 0, 0.55);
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

  .handle::before,
  .handle::after {
    content: "";
    position: absolute;
    left: 11.5px;
    top: 11.5px;
    width: 3px;
    height: 3px;
    background: repeating-linear-gradient(90deg, var(--ink) 0 3px, transparent 3px 5px);
  }

  .handle:is(.nw, .ne, .se, .sw)::before {
    width: 13px;
  }

  .handle:is(.nw, .ne, .se, .sw)::after {
    height: 13px;
    background: repeating-linear-gradient(180deg, var(--ink) 0 3px, transparent 3px 5px);
  }

  .handle:is(.n, .s, .e, .w)::before {
    left: 1.5px;
    width: 23px;
  }

  .handle:is(.n, .s, .e, .w)::after {
    content: none;
  }

  /* The corner L is drawn for the top left; the others mirror it. */
  .handle.ne {
    transform: scaleX(-1);
  }

  .handle.sw {
    transform: scaleY(-1);
  }

  .handle.se {
    transform: scale(-1, -1);
  }

  .handle.e,
  .handle.w {
    transform: rotate(90deg);
  }

  .handle.n,
  .handle.s {
    cursor: ns-resize;
  }

  .handle.e,
  .handle.w {
    cursor: ew-resize;
  }

  .handle.nw,
  .handle.se {
    cursor: nwse-resize;
  }

  .handle.ne,
  .handle.sw {
    cursor: nesw-resize;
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
