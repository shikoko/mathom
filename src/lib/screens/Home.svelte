<script lang="ts">
  import { tick, untrack } from "svelte";
  import { cubicOut } from "svelte/easing";
  import { fade, scale } from "svelte/transition";
  import { board, sayWay } from "../board.svelte";
  import {
    api,
    type HomeStats,
    type ItemSummary,
    type Overview,
    type Place,
    type PlanInput,
    type Point,
    type Rect,
  } from "../api";
  import { app } from "../app.svelte";
  import House, { type HousePin } from "../components/House.svelte";
  import House3D from "../components/House3D.svelte";
  import type { Level3D, Overlay3D, Preview3D, RoomPreview3D } from "../house3d/stage";
  import { METRE, newPieceSpot } from "../house3d/set";
  import { fileNameOf, isModelFile, matchPiece } from "../scan/files";
  import { foundOnPlan, MATCHES } from "../scan/room";
  import ScanPanel from "../scan/ScanPanel.svelte";
  import { scans, type ScanHouse, type ScanTarget } from "../scan/scans.svelte";
  import FirstRun from "../components/FirstRun.svelte";
  import FirstSteps from "../components/FirstSteps.svelte";
  import Icon from "../components/Icon.svelte";
  import LevelStack from "../components/LevelStack.svelte";
  import RoomColour from "../components/RoomColour.svelte";
  import Thumb from "../components/Thumb.svelte";
  import WidgetGallery from "../components/WidgetGallery.svelte";
  import { money, nameList, plural, withinRoom } from "../format";
  import { firstRun } from "../firstRun.svelte";
  import { drawn } from "../motion";
  import {
    clampToRoom,
    collides,
    cornersOf,
    footprint,
    freeSpot,
    layoutPins,
    layoutRooms,
    layoutZones,
    levelsOf,
    overlapping,
    zoneAt,
    zoneFits,
    zoneSpot,
  } from "../plan";
  import { boxAround, isSimple, SHAPES, shapeIn, translate, withoutFolds, type ShapeKind } from "../shape";
  import { ariaShortcut, cap, keyName, modHeld, shortcut } from "../platform";
  import { paths } from "../router.svelte";
  import {
    COLS,
    DEFAULT_BOARD,
    ROWS,
    WIDGETS,
    bestWay,
    fits,
    makeWay,
    moveCells,
    resizeCells,
    shrinkClear,
    type Cells,
    type Corner,
    type Way,
    type Widget,
    type WidgetKind,
  } from "../widgets";
  import ByRoom from "../widgets/ByRoom.svelte";
  import Ending from "../widgets/Ending.svelte";
  import Figure from "../widgets/Figure.svelte";
  import Gaps from "../widgets/Gaps.svelte";
  import Heatmap from "../widgets/Heatmap.svelte";
  import Insurance from "../widgets/Insurance.svelte";
  import Recent from "../widgets/Recent.svelte";
  import Rediscover from "../widgets/Rediscover.svelte";
  import Totals from "../widgets/Totals.svelte";
  import Warranties from "../widgets/Warranties.svelte";

  const PILLS = 8;

  let overview = $state<Overview | null>(null);
  /** What the widgets show, worked out from the whole library. */
  let stats = $state<HomeStats | null>(null);
  /** A room a widget points at, lifted on the house while it does. */
  let pointed = $state<string | null>(null);
  let places = $state<Place[]>([]);
  let roomItems = $state<ItemSummary[]>([]);
  let editing = $state(false);
  let selected = $state<string | null>(null);
  let addingRoom = $state(false);
  /** The corner picked on the selected room, if any. */
  let corner = $state<number | null>(null);
  /** The house, for giving a room a shape to start from. */
  let house = $state<ReturnType<typeof House>>();
  /** Corners move on their own, at any angle, instead of resizing the room with its walls square. */
  let freeCorners = $state(false);
  /** Floor mode: dragging over the plan adds floor to the picked room or zone, or takes it away. */
  let painting = $state(false);
  let erasing = $state(false);
  let newRoom = $state("");
  /** The level being renamed on the level stack, if any ("" for a home's unsaved ground floor). */
  let renamingLevel = $state<string | null>(null);
  // The board: widgets on a fixed grid that stretches with the window.

  const GAP = 12;
  const CORNERS: Corner[] = ["nw", "ne", "sw", "se"];
  let boardW = $state(0);
  let boardH = $state(0);
  let gallery = $state(false);
  /** While the window is being resized, widgets keep up instead of easing. */
  let resizing = $state(false);
  let resized: ReturnType<typeof setTimeout> | undefined;

  function onresize() {
    resizing = true;
    clearTimeout(resized);
    resized = setTimeout(() => (resizing = false), 200);
  }
  const cellW = $derived(Math.max((boardW - GAP * (COLS - 1)) / COLS, 1));
  const cellH = $derived(Math.max((boardH - GAP * (ROWS - 1)) / ROWS, 1));

  interface Box {
    left: number;
    top: number;
    width: number;
    height: number;
  }

  function boxOf(c: Cells): Box {
    return {
      left: c.x * (cellW + GAP),
      top: c.y * (cellH + GAP),
      width: c.w * cellW + (c.w - 1) * GAP,
      height: c.h * cellH + (c.h - 1) * GAP,
    };
  }

  /** A widget being moved (no corner) or resized (by a corner). */
  interface Grab {
    kind: WidgetKind;
    corner: Corner | null;
    from: Cells;
    start: { x: number; y: number };
    dx: number;
    dy: number;
    to: Cells;
    ok: boolean;
  }
  let grab = $state<Grab | null>(null);

  // Arranging is something you do on Home; it ends when you leave.
  $effect(() => () => {
    board.arranging = false;
  });

  // Undo for the room made for a widget lasts while arranging.
  $effect(() => {
    if (!board.arranging) board.madeRoom = null;
  });

  function startGrab(event: PointerEvent, widget: Widget, corner: Corner | null) {
    if (!board.arranging || event.button !== 0) return;
    if (!corner && (event.target as HTMLElement).closest("button")) return;
    event.preventDefault();
    event.stopPropagation();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    const from = { x: widget.x, y: widget.y, w: widget.w, h: widget.h };
    grab = { kind: widget.kind, corner, from, start: { x: event.clientX, y: event.clientY }, dx: 0, dy: 0, to: from, ok: true };
  }

  function moveGrab(event: PointerEvent) {
    if (!grab) return;
    grab.dx = event.clientX - grab.start.x;
    grab.dy = event.clientY - grab.start.y;
    const cx = Math.round(grab.dx / (cellW + GAP));
    const cy = Math.round(grab.dy / (cellH + GAP));
    grab.to = grab.corner
      ? resizeCells(grab.from, grab.corner, cx, cy, WIDGETS[grab.kind])
      : moveCells(grab.from, cx, cy);
    grab.ok = fits(grab.to, board.others(grab.kind));
  }

  function endGrab() {
    if (!grab) return;
    if (grab.ok) board.place(grab.kind, grab.to);
    grab = null;
  }

  /** Where a widget is drawn: its cells, or under the pointer while it's held. */
  function boxFor(widget: Widget): Box {
    if (editing && widget.kind === "house") return { left: 0, top: 0, width: boardW, height: boardH };
    const at = boxOf(widget);
    if (grab?.kind !== widget.kind) return at;
    if (!grab.corner) return { ...at, left: at.left + grab.dx, top: at.top + grab.dy };
    // Resizing follows the pointer, but no further than the widget can go.
    const lo = boxOf({ ...grab.from, ...WIDGETS[grab.kind].min });
    const hi = boxOf({ ...grab.from, ...WIDGETS[grab.kind].max });
    const west = grab.corner.includes("w");
    const north = grab.corner.includes("n");
    const width = Math.min(Math.max(at.width + (west ? -grab.dx : grab.dx), lo.width), hi.width);
    const height = Math.min(Math.max(at.height + (north ? -grab.dy : grab.dy), lo.height), hi.height);
    return {
      left: west ? at.left + at.width - width : at.left,
      top: north ? at.top + at.height - height : at.top,
      width,
      height,
    };
  }

  /** Arrow keys move the focused widget a cell; with Shift they resize it. */
  function nudge(event: KeyboardEvent, widget: Widget) {
    if (!board.arranging || event.target !== event.currentTarget) return;
    if ((event.key === "Delete" || event.key === "Backspace") && widget.kind !== "house") {
      event.preventDefault();
      board.remove(widget.kind);
      return;
    }
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!step) return;
    event.preventDefault();
    const [dx, dy] = step;
    const to = event.shiftKey ? resizeCells(widget, "se", dx, dy, WIDGETS[widget.kind]) : moveCells(widget, dx, dy);
    board.place(widget.kind, to);
  }

  /** A widget dragged out of the gallery, on its way to the board. */
  interface Incoming {
    kind: WidgetKind;
    x: number;
    y: number;
    to: Cells | null;
    ok: boolean;
    /** Over other widgets: how they'd make way for it. */
    way: Way | null;
  }

  /**
   * A widget added from the gallery while Home is full: room is made for it
   * where that costs least, by shrinking what can shrink (see bestWay). The
   * gallery goes first, so the board can be seen making room.
   */
  function makeRoomFor(kind: WidgetKind) {
    const way = bestWay(kind, board.widgets);
    if (!way) return app.toast(`${WIDGETS[kind].name} won't fit on Home, even with everything else smaller.`);
    gallery = false;
    setTimeout(() => board.makeRoom(way), 240);
  }
  let incoming = $state<Incoming | null>(null);
  let boardEl = $state<HTMLElement>();

  /** Its size as it comes out of the gallery: the size it's added at. */
  const incomingBox = $derived(incoming ? boxOf({ x: 0, y: 0, ...WIDGETS[incoming.kind].size }) : null);

  function bring(kind: WidgetKind, event: PointerEvent) {
    gallery = false;
    incoming = { kind, x: event.clientX, y: event.clientY, to: null, ok: false, way: null };
    follow(event);
  }

  function follow(event: PointerEvent) {
    if (!incoming || !boardEl || !incomingBox) return;
    incoming.x = event.clientX;
    incoming.y = event.clientY;
    const at = boardEl.getBoundingClientRect();
    const over = event.clientX >= at.left && event.clientX <= at.right && event.clientY >= at.top && event.clientY <= at.bottom;
    const { w, h } = WIDGETS[incoming.kind].size;
    // Held by the middle of its top edge, as it was picked up.
    const left = event.clientX - incomingBox.width / 2 - at.left;
    const top = event.clientY - 20 - at.top;
    const to = moveCells({ x: 0, y: 0, w, h }, Math.round(left / (cellW + GAP)), Math.round(top / (cellH + GAP)));
    incoming.to = over ? to : null;
    incoming.ok = over && fits(to, board.widgets);
    // Over other widgets, they make way for it when it's dropped.
    incoming.way = over && !incoming.ok ? makeWay(incoming.kind, to, board.widgets) : null;
  }

  function land() {
    if (!incoming) return;
    const { kind, to, ok, way } = incoming;
    incoming = null;
    // Dropped where it can't go: back to the gallery to try again.
    if (way) board.makeRoom(way);
    else if (ok && to) board.add(kind, to);
    else gallery = true;
  }

  /** Where a held widget will land, lit in the accent, or in red where it can't. */
  const landing = $derived.by(() => {
    if (grab) return { box: boxOf(grab.to), ok: grab.ok };
    if (incoming?.to) return { box: boxOf(incoming.to), ok: incoming.ok || !!incoming.way };
    return null;
  });

  /** How the others would make way for a widget dragged over them. */
  const way = $derived(incoming?.way ?? null);
  /** Widgets that would go back to the gallery: still shown, fading, where they are. */
  const going = $derived(new Set(way?.removed ?? []));
  /** The board as drawn: as it would be with the dragged widget dropped. */
  const shown = $derived.by((): Widget[] => {
    if (onboarding) return [startingHouse];
    if (!way) return board.widgets;
    return [...way.widgets.filter((w) => w.kind !== way.kind), ...board.widgets.filter((w) => going.has(w.kind))];
  });

  /** Where a widget that's going says so: the middle of the part of it still showing. */
  function tagIn(widget: Widget): { left: number; top: number } | null {
    const seen = incoming?.to ? shrinkClear(widget, incoming.to, { w: 1, h: 1 }) : widget;
    if (!seen) return null;
    const tile = boxOf(widget);
    const part = boxOf(seen);
    return { left: part.left - tile.left + part.width / 2, top: part.top - tile.top + part.height / 2 };
  }

  function startArranging() {
    app.homeRoom = null;
    board.arranging = true;
  }

  /** Which way the last change of level went: 1 up, -1 down. */
  let climb = $state(1);

  // The top bar steps back while the plan is being edited.
  $effect(() => {
    app.editingPlan = editing;
    return () => (app.editingPlan = false);
  });

  // Editing the plan and arranging are left like a screen: by the close
  // button in the top bar, as well as Done and Escape.
  $effect(() => {
    if (editing) return app.offerClose("Stop editing the plan", stopEditing);
    if (board.arranging) return app.offerClose("Stop arranging", () => (board.arranging = false));
  });

  $effect(() => {
    void app.version;
    void scans.load();
    Promise.all([api.overview(), api.places(), api.homeStats()]).then(([o, p, s]) => {
      overview = o;
      places = p;
      stats = s;
      drawn();
    }, app.fail);
  });

  const home = $derived(places.find((p) => p.kind === "home") ?? null);
  const levels = $derived(levelsOf(places));
  const level = $derived.by(() => {
    if (levels.length === 0) return null;
    const chosen = levels.find((l) => l.id === app.homeLevel);
    if (chosen) return chosen;
    const focused = places.find((p) => p.id === app.homeRoom)?.levelId;
    return (
      levels.find((l) => l.id === focused) ??
      levels.reduce((best, l) => (l.totalCount > best.totalCount ? l : best), levels[0])
    );
  });
  const levelId = $derived(level?.id ?? null);
  const rooms = $derived(layoutRooms(places, levelId));
  const zones = $derived(layoutZones(places, rooms));
  const focus = $derived(!editing && rooms.some((r) => r.id === app.homeRoom) ? app.homeRoom : null);
  const room = $derived(places.find((p) => p.id === focus) ?? null);
  /** The room or zone selected in the editor. */
  const picked = $derived(
    editing ? (places.find((p) => p.id === selected && (p.kind === "room" || p.kind === "zone")) ?? null) : null,
  );
  /** The room it is, or is in: where Add zone puts a zone. */
  const pickedRoom = $derived(picked?.kind === "zone" ? (places.find((p) => p.id === picked.parentId) ?? null) : picked);
  // Floor mode is for the room picked; with none, it ends.
  $effect(() => {
    if (!picked) painting = erasing = false;
  });

  /** The shapes a room can start from, in words and as a little outline on a 16-unit square. */
  const SHAPE_WORDS: Record<ShapeKind, { name: string; a: string; icon: string }> = {
    rect: { name: "Rectangle", a: "a rectangle", icon: "2,4 14,4 14,12 2,12" },
    l: { name: "L shape", a: "an L", icon: "2,3 8,3 8,8 14,8 14,13 2,13" },
    t: { name: "T shape", a: "a T", icon: "2,3 14,3 14,8 10,8 10,13 6,13 6,8 2,8" },
    u: { name: "U shape", a: "a U", icon: "2,3 6,3 6,8 10,8 10,3 14,3 14,13 2,13" },
    s: { name: "S shape", a: "an S", icon: "6,3 14,3 14,8 10,8 10,13 2,13 2,8 6,8" },
    plus: { name: "Cross", a: "a cross", icon: "6,2 10,2 10,6 14,6 14,10 10,10 10,14 6,14 6,10 2,10 2,6 6,6" },
  };

  /** Which of the shapes the picked room is, as it was made, if it still is one. */
  const pickedShape = $derived.by(() => {
    if (!picked?.rect) return null;
    const corners = cornersOf({ rect: picked.rect, outline: picked.outline ?? null });
    const key = (p: Point) => `${p.x},${p.y}`;
    const has = new Set(corners.map(key));
    return (
      SHAPES.find((kind) => {
        const shape = shapeIn(kind, picked.rect!);
        return shape && shape.length === corners.length && shape.every((p) => has.has(key(p)));
      }) ?? null
    );
  });

  /** Starts adding floor, or taking it away; the same again ends floor mode. */
  function brush(erase: boolean) {
    painting = !(painting && erasing === erase);
    erasing = erase;
  }

  /** The height of floor mode's legend over the plan, which the plan keeps clear of. */
  let floorBar = $state(0);
  /** What dragging does in floor mode, for the legend on the plan. */
  const floorHow = $derived.by(() => {
    if (!picked) return "";
    const name = picked.name;
    const room = picked.kind === "zone" ? (pickedRoom?.name ?? "its room") : null;
    if (!erasing) return `Drag from ${name}'s edge out across ${room ?? "the plan"}. The squares you go over join ${name}.`;
    const zoned = picked.kind === "room" && places.some((p) => p.kind === "zone" && p.parentId === picked.id);
    const gone = room ? `go back to ${room}` : "go";
    return `Drag in from ${name}'s walls. The squares you go over ${gone}, and any piece you cut off goes too.${zoned ? " Floor under its zones stays." : ""}`;
  });

  /** Makes the picked room or zone one of the shapes, in the space it takes up now. */
  function reshapeAs(kind: ShapeKind) {
    if (!picked?.rect || !house) return;
    const words = SHAPE_WORDS[kind];
    const corners = shapeIn(kind, picked.rect);
    if (!corners) return app.toast(`${picked.name} is too small to make ${words.a}.`);
    const why = house.reshapeTo(picked.id, corners);
    if (why) app.toast(`Can't make ${picked.name} ${words.a}. ${why}.`);
    corner = null;
  }

  let latest = 0;
  $effect(() => {
    void app.version;
    const id = focus;
    const ticket = ++latest;
    if (!id) {
      roomItems = [];
      return;
    }
    api.items({ placeId: id }).then((items) => {
      if (ticket === latest) roomItems = items;
    }, app.fail);
  });

  // The house on Home is drawn in 3D (House3D), every level at once so they
  // can lift and settle as you move between them. Furniture that has been put
  // on the plan stands in its room; tapping a room opens it as a set.
  let no3d = $state(false);
  /** Scans that wouldn't load: their pieces stay blocks. */
  let brokenScans = $state<Set<string>>(new Set());
  const levels3d = $derived.by((): Level3D[] => {
    if (no3d) return [];
    const list = levels.length ? levels.map((l) => l.id) : [null];
    return list.map((id) => {
      const rs = layoutRooms(places, id);
      const zs = layoutZones(places, rs);
      const ps = layoutPins(places, rs, zs).flatMap((pin) => {
        const place = places.find((p) => p.id === pin.id);
        if (!place || pin.placed === false) return [];
        const model = brokenScans.has(pin.id) ? undefined : scans.models[pin.id];
        const scanned = model
          ? {
              size: [model.width * METRE, model.depth * METRE, model.height * METRE] as [number, number, number],
              scan: { url: api.fileUrl(model.light), turn: model.turn },
            }
          : {};
        return [{ id: pin.id, roomId: pin.roomId, x: pin.x, y: pin.y, name: place.name, ...scanned }];
      });
      // Rooms' scans, where they've been lined up on the plan.
      const roomScans = rs.flatMap((r) => {
        const model = brokenScans.has(r.id) ? undefined : scans.models[r.id];
        if (!model?.outline || !model.at || model.ceiling == null) return [];
        const { at, turn, ceiling, outline } = model;
        return [{ room: r.id, url: api.fileUrl(model.light), at, turn, ceiling, outline }];
      });
      return { id: id ?? "", rooms: rs, zones: zs, pins: ps, roomScans };
    });
  });
  const scannedPieces = $derived(new Set(Object.keys(scans.models)));

  // 3D scans of furniture (scan/scans.svelte.ts): a piece tapped in the set
  // offers "+ Scan"; a scan file dropped on a piece, the floor or a room opens
  // the panel with it.
  let pickedPiece = $state<string | null>(null);
  let scanPanelW = $state(0);
  let scanOverPanel = $state(false);
  $effect(() => {
    // Another room, or none: what was picked in the last one goes.
    void focus;
    pickedPiece = null;
  });
  $effect(() => {
    const p = scans.panel;
    if (!p) return;
    // The panel belongs to its room; when that room closes, so does the panel.
    const room = scanRoom(p.target);
    if (room && room !== focus && p.step !== "kept") untrack(() => scans.close());
  });

  const level3dOf = (room: string) => levels3d.find((l) => l.rooms.some((r) => r.id === room));
  function scanRoom(target: ScanTarget): string | null {
    if (target.kind === "new-room") return null;
    if (target.kind !== "piece") return target.room;
    return levels3d.flatMap((l) => l.pins).find((p) => p.id === target.id)?.roomId ?? null;
  }
  const roomPieces = (room: string) => (level3dOf(room)?.pins ?? []).filter((p) => p.roomId === room);
  function roomCorners(room: string) {
    const shape = level3dOf(room)?.rooms.find((r) => r.id === room);
    return shape ? cornersOf(shape) : [];
  }
  const spotOf = (room: string) => newPieceSpot(roomCorners(room), roomPieces(room));
  function zoneIn(room: string, at: Point): string | null {
    return zoneAt(at, (level3dOf(room)?.zones ?? []).filter((z) => z.roomId === room))?.id ?? null;
  }

  /** Why a room can't have these corners: walls that cross, another room in the way, or zones that wouldn't fit. */
  function whyNot(room: string, corners: Point[]): string | null {
    const level = level3dOf(room);
    if (!level) return "It isn't on the plan";
    const to = withoutFolds(corners);
    if (!isSimple(to)) return "Its walls would cross";
    const fp = footprint(to);
    const blocked = overlapping(fp, level.rooms, room);
    if (blocked.length) return `It would overlap ${nameList(blocked.map((r) => r.name))}`;
    const strays = level.zones.filter((z) => z.roomId === room && !zoneFits(z, fp));
    if (strays.length) return `${nameList(strays.map((z) => z.name))} wouldn't fit in it`;
    return null;
  }

  // What room scans need to know of the plan, and do to it.
  const scanHouse: ScanHouse = {
    corners: roomCorners,
    pieces: (room) => roomPieces(room).map((p) => ({ id: p.id, name: p.name })),
    roomOf: (piece) => levels3d.flatMap((l) => l.pins).find((p) => p.id === piece)?.roomId ?? null,
    spotOf,
    zoneAt: zoneIn,
    whyNot,
    async reshape(room, corners) {
      const { rect, outline } = footprint(withoutFolds(corners));
      moveRoom(room, rect, outline);
      await Promise.all([...pending.keys()].map(flush));
    },
    async addRoom(name, level, corners) {
      const fresh = await api.places();
      const parentId = level || fresh.find((p) => p.kind === "home")?.id;
      if (!parentId) throw new Error("There's no home to put it in.");
      const there = layoutRooms(fresh, level || null);
      const box = boxAround(corners);
      const spot = freeSpot(there, { w: box.w, h: box.h });
      const [dx, dy] = [spot.x - box.x, spot.y - box.y];
      const place = await api.createPlace({ parentId, kind: "room", name: name ?? `Room ${there.length + 1}` });
      const fp = footprint(translate(corners, dx, dy));
      await api.setPlan(place.id, { rect: fp.rect, outline: fp.outline });
      return { id: place.id, at: { x: dx, y: dy } };
    },
  };
  $effect(() => {
    scans.house = scanHouse;
    return () => {
      if (scans.house === scanHouse) scans.house = null;
    };
  });

  function dropScan(paths: string[], target: ScanTarget | { kind: "panel" } | null) {
    const [path] = paths;
    // Several dropped off the rooms: each a room of its own.
    if (paths.length > 1 && target?.kind === "new-room") return void scans.addRooms(paths, target.level);
    if (paths.length > 1) app.toast(`One scan at a time: this is ${fileNameOf(path)}.`);
    if (!target) return app.toast("Drop a scan on a room, or on a piece in one.");
    if (target.kind === "panel") return void scans.use(path);
    pickedPiece = null;
    if (target.kind === "room") {
      app.homeRoom = target.room;
      const piece = matchPiece(fileNameOf(path), roomPieces(target.room));
      return scans.open(target, { path, piece, spot: spotOf(target.room) });
    }
    scans.open(target, { path });
  }

  /** "+ Scan" on a piece, or on the room open as a set. */
  function scanOf(id: string) {
    pickedPiece = null;
    if (rooms.some((r) => r.id === id)) scans.open({ kind: "room", room: id }, { whole: true });
    else scans.open({ kind: "piece", id });
  }

  // Before there are rooms, room scans dropped on Home, or chosen, each make
  // their room, with the pieces they found.
  const empty = $derived(!!overview && !(rooms.length || editing || levels.length));
  let scansOver = $state(false);
  $effect(() => {
    if (!empty) return;
    return api.onFileDrop({
      over: (paths) => (scansOver = !paths.length || paths.some(isModelFile)),
      leave: () => (scansOver = false),
      drop: (paths) => {
        scansOver = false;
        const files = paths.filter(isModelFile);
        if (files.length) void scans.addRooms(files, "");
        else if (paths.length) app.toast("Drop room scans: GLB, glTF, OBJ or USDZ files.");
      },
    });
  });
  async function chooseRoomScans() {
    const files = await api.pickModelFiles();
    if (files.length) await scans.addRooms(files, "");
  }

  /** The scan in the panel, shown in the room before it's kept. */
  const preview3d = $derived.by((): Preview3D | null => {
    const p = scans.panel;
    if (!p?.incoming || p.whole) return null;
    const room = scanRoom(p.target);
    if (!room) return null;
    const { width, depth, height } = p.incoming.facts;
    return {
      glb: p.incoming.glb,
      pin: scans.piece ?? p.made,
      room,
      at: p.target.kind === "floor" ? p.target.at : p.spot,
      turn: p.turn,
      size: [width, depth, height],
      kept: p.step === "kept",
    };
  });
  /** A room's scan in the panel, lined up with its room before it's kept. */
  const roomPreview3d = $derived.by((): RoomPreview3D | null => {
    const p = scans.panel;
    const facts = p?.incoming?.facts;
    if (!p?.whole || !p.fit || !facts?.outline || facts.ceiling == null || p.target.kind !== "room") return null;
    const { x, y, turn } = p.fit;
    return { glb: p.incoming!.glb, room: p.target.room, at: { x, y }, turn, ceiling: facts.ceiling, outline: facts.outline, kept: p.step === "kept" };
  });
  /** Over a room's scan: its walls, the drawn room's where they differ, the pieces it found that will be kept. */
  const overlay3d = $derived.by((): Overlay3D | null => {
    const p = scans.panel;
    const room = scans.room;
    if (!p || !room || p.step === "kept") return null;
    const outline = p.incoming?.facts.outline;
    if (outline && p.fit) {
      const ghosts = p.found.filter((f) => f.take).map((f) => foundOnPlan(f.piece, p.fit!));
      // Once the scan's shape is picked, the drawing's no longer the room's.
      const drawn = p.fit.score < MATCHES && !p.reshape;
      return { room, outline, at: { x: p.fit.x, y: p.fit.y }, turn: p.fit.turn, drawn, ghosts };
    }
    const kept = scans.models[room];
    if (p.incoming || !kept?.outline || !kept.at) return null;
    return { room, outline: kept.outline, at: kept.at, turn: kept.turn, drawn: scans.keptMatch(room) < MATCHES, ghosts: [] };
  });
  const panelPiece = $derived(scans.piece ? (places.find((p) => p.id === scans.piece)?.name ?? null) : null);
  const panelRoom = $derived.by(() => {
    const room = scans.panel ? scanRoom(scans.panel.target) : null;
    return room ? (rooms.find((r) => r.id === room)?.name ?? "") : "";
  });
  const pieceLinks = $derived(Object.fromEntries(levels3d.flatMap((l) => l.pins.map((p) => [p.id, paths.items(p.id)]))));

  // The plan editor keeps the SVG house. Into the editor, it takes over from
  // the 3D house at the same turn and then lays itself flat; out of it, it
  // stands back up before the 3D house comes back.
  let svgHouse = $state(false);
  let flatPlan = $state(false);
  $effect(() => {
    if (editing) {
      svgHouse = true;
      let frame = requestAnimationFrame(() => (frame = requestAnimationFrame(() => (flatPlan = true))));
      return () => cancelAnimationFrame(frame);
    }
    flatPlan = false;
    const timer = setTimeout(() => (svgHouse = false), 700);
    return () => clearTimeout(timer);
  });
  const in3d = $derived(!no3d && !svgHouse && !editing && !!overview && rooms.length > 0);

  const pins = $derived<HousePin[]>(
    layoutPins(places, rooms, zones).flatMap((pin) => {
      const place = places.find((p) => p.id === pin.id);
      if (!place || (!editing && place.totalCount === 0)) return [];
      return [{ ...pin, on: pin.roomId === focus, name: place.name, href: paths.items(place.id) }];
    }),
  );

  const summary = $derived.by(() => {
    if (roomItems.length === 0) return "Nothing stored here yet";
    const spots = new Set(roomItems.map((i) => i.placeId)).size;
    return `${plural(roomItems.length, "item")} in ${plural(spots, "place")}`;
  });

  const levelSummary = $derived.by(() => {
    const count = level ? level.totalCount : (overview?.itemCount ?? 0);
    return `${plural(count, "item")} in ${plural(rooms.length, "room")}`;
  });

  function pick(id: string) {
    app.homeRoom = focus === id ? null : id;
  }

  function showLevel(id: string) {
    const from = level?.position ?? 0;
    const to = levels.find((l) => l.id === id)?.position ?? 0;
    if (id === levelId) return;
    climb = to >= from ? 1 : -1;
    app.homeLevel = id;
    selected = null;
  }

  // Editing the plan.

  function startEditing() {
    board.arranging = false;
    selected = focus;
    editing = true;
    // Rooms that were only lined up get their spot written down, so moving
    // one doesn't shuffle the rest.
    for (const shape of rooms) {
      const place = places.find((p) => p.id === shape.id);
      if (place && !place.rect) {
        place.rect = shape.rect;
        save(place.id, { rect: shape.rect });
      }
    }
  }

  function stopEditing() {
    editing = false;
    selected = null;
    addingRoom = false;
    renamingLevel = null;
    app.homeRoom = null;
  }

  const pending = new Map<string, { plan: PlanInput; timer: ReturnType<typeof setTimeout> }>();

  function save(id: string, plan: PlanInput) {
    clearTimeout(pending.get(id)?.timer);
    pending.set(id, { plan, timer: setTimeout(() => flush(id), 250) });
  }

  function flush(id: string): Promise<unknown> {
    const job = pending.get(id);
    if (!job) return Promise.resolve();
    clearTimeout(job.timer);
    pending.delete(id);
    return api.setPlan(id, job.plan).catch((error) => {
      app.fail(error);
      app.changed();
    });
  }

  // Nothing waits behind the screen once it's gone.
  $effect(() => () => [...pending.keys()].forEach(flush));

  /** A room or zone moved or reshaped on the plan. */
  function moveRoom(id: string, rect: Rect, outline: Point[] | null) {
    const place = places.find((p) => p.id === id);
    const area = rooms.find((r) => r.id === id) ?? zones.find((z) => z.id === id);
    if (!place || !area) return;
    place.rect = rect;
    place.outline = outline;
    save(id, { rect, outline });
    // Furniture moves with its room or zone, and stays inside it when it's
    // reshaped. A room's zones move with it.
    const [before, after] = [cornersOf(area), cornersOf({ rect, outline })];
    const [dx, dy] = [after[0].x - before[0].x, after[0].y - before[0].y];
    const moved =
      before.length === after.length &&
      before.every((p, i) => Math.abs(after[i].x - p.x - dx) < 1e-9 && Math.abs(after[i].y - p.y - dy) < 1e-9);
    if (moved && place.kind === "room") {
      for (const zone of places.filter((p) => p.kind === "zone" && p.parentId === id && p.rect)) {
        zone.rect = { ...zone.rect!, x: zone.rect!.x + dx, y: zone.rect!.y + dy };
        zone.outline = zone.outline ? translate(zone.outline, dx, dy) : null;
        save(zone.id, { rect: zone.rect, outline: zone.outline });
      }
    }
    const inside = place.kind === "zone" ? (p: Place) => p.zoneId === id : (p: Place) => p.roomId === id;
    for (const piece of places.filter((p) => p.kind === "furniture" && inside(p) && p.pin)) {
      const pin = moved ? { x: piece.pin!.x + dx, y: piece.pin!.y + dy } : clampToRoom(piece.pin!, { rect, outline });
      if (pin.x !== piece.pin!.x || pin.y !== piece.pin!.y) {
        piece.pin = pin;
        save(piece.id, { pin });
      }
    }
  }

  /** Furniture dragged on the plan: dropped in a zone, it goes in that zone; outside them, in the room. */
  async function movePin(id: string, pin: Point) {
    const place = places.find((p) => p.id === id);
    if (!place) return;
    place.pin = pin;
    save(id, { pin });
    const home = zoneAt(pin, zones.filter((z) => z.roomId === place.roomId))?.id ?? place.roomId;
    if (home && home !== place.parentId) {
      flush(id);
      if (await attempt(() => api.updatePlace(id, { parentId: home }))) app.changed();
    }
  }

  /** A new zone in the picked room, on a free part of its floor, named for you to rename. */
  async function addZone() {
    const room = pickedRoom;
    const shape = rooms.find((r) => r.id === room?.id);
    if (!room || !shape) return;
    const taken = zones.filter((z) => z.roomId === room.id);
    const rect = zoneSpot(shape, taken);
    if (!rect) {
      app.fail(`${room.name} has no floor left for another zone. Make its zones smaller first.`);
      return;
    }
    const added = await attempt(async () => {
      const zone = await api.createPlace({ parentId: room.id, kind: "zone", name: `Zone ${taken.length + 1}` });
      return api.setPlan(zone.id, { rect });
    });
    if (!added) return;
    // Furniture already standing there goes into the zone.
    const zone = { id: added.id, name: added.name, roomId: room.id, rect };
    for (const piece of places.filter((p) => p.kind === "furniture" && p.parentId === room.id && p.pin)) {
      if (zoneAt(piece.pin!, [zone])) await attempt(() => api.updatePlace(piece.id, { parentId: zone.id }));
    }
    selected = added.id;
    naming = added.id;
    app.changed();
  }

  // A new zone is named straight away, once the plan has it and its name
  // field is showing.
  let naming = $state<string | null>(null);
  $effect(() => {
    if (!naming || picked?.id !== naming || !nameField) return;
    naming = null;
    void tick().then(() => {
      nameField?.focus();
      nameField?.select();
    });
  });

  async function attempt<T>(work: () => Promise<T>): Promise<T | undefined> {
    try {
      return await work();
    } catch (error) {
      app.fail(error);
      return undefined;
    }
  }

  /** Where the next room goes: beside the others, where the plan shows a spare tile. */
  const spare = $derived(editing && rooms.length > 0 ? freeSpot(rooms) : null);

  function startRoom() {
    newRoom = "";
    addingRoom = true;
  }

  async function addRoom() {
    const name = newRoom.trim();
    const parentId = levelId ?? home?.id;
    if (!name || !parentId) return;
    const rect = spare ?? freeSpot(rooms);
    const added = await attempt(async () => {
      const place = await api.createPlace({ parentId, kind: "room", name });
      return api.setPlan(place.id, { rect });
    });
    if (!added) return;
    newRoom = "";
    addingRoom = false;
    selected = added.id;
    app.changed();
  }

  async function recolor(place: Place, color: string | null) {
    const before = place.color;
    place.color = color;
    if ((await attempt(() => api.setColor(place.id, color))) === undefined) place.color = before;
  }

  function cancelRoom() {
    addingRoom = false;
    newRoom = "";
  }

  async function rename(place: Place, name: string) {
    if (!name.trim() || name.trim() === place.name) return;
    if (await attempt(() => api.updatePlace(place.id, { name }))) app.changed();
  }

  async function moveToLevel(place: Place, parentId: string) {
    const moved = await attempt(async () => {
      await api.updatePlace(place.id, { parentId });
      // Its spot may be taken on the other level; then it goes beside the
      // rooms there, keeping its size, and its furniture goes with it.
      const there = layoutRooms(places, parentId).filter((r) => r.id !== place.id);
      const from = place.rect;
      if (from && collides({ rect: from, outline: place.outline }, there)) {
        const rect = freeSpot(there, { w: from.w, h: from.h });
        const [dx, dy] = [rect.x - from.x, rect.y - from.y];
        const outline = place.outline ? translate(place.outline, dx, dy) : null;
        await api.setPlan(place.id, { rect, outline });
        for (const zone of places.filter((p) => p.kind === "zone" && p.parentId === place.id && p.rect)) {
          await api.setPlan(zone.id, {
            rect: { ...zone.rect!, x: zone.rect!.x + dx, y: zone.rect!.y + dy },
            outline: zone.outline ? translate(zone.outline, dx, dy) : null,
          });
        }
        for (const piece of places.filter((p) => p.kind === "furniture" && p.roomId === place.id && p.pin)) {
          await api.setPlan(piece.id, { pin: { x: piece.pin!.x + rect.x - from.x, y: piece.pin!.y + rect.y - from.y } });
        }
      }
      return true;
    });
    if (moved) {
      selected = null;
      app.changed();
    }
  }

  async function remove(place: Place) {
    // Deleting answers with nothing, so say when it worked.
    if (!(await attempt(async () => (await api.deletePlace(place.id), true)))) return;
    if (place.kind === "level") app.homeLevel = null;
    // What was in a zone is back in its room, which stays picked.
    selected = place.kind === "zone" ? place.parentId : null;
    app.changed();
  }

  // Getting started. Before there are rooms Home is the welcome and then
  // the first steps; once there are rooms, the steps stand beside the house
  // until the first thing is added. Until then the other widgets have
  // nothing to show, so they wait and come in with it.
  const onboarding = $derived(
    !!overview && overview.itemCount === 0 && !firstRun.stepsHidden && !board.arranging,
  );
  const startingHouse = DEFAULT_BOARD.find((w) => w.kind === "house")!;
  /** Every room on every level: with only one, placing furniture starts in it. */
  const roomIds = $derived(places.filter((p) => p.kind === "room").map((p) => p.id));
  const stepsCells: Cells = { x: startingHouse.w, y: 0, w: COLS - startingHouse.w, h: ROWS };

  async function addLevel(where: "above" | "below", name: string) {
    if (!home) return;
    const heights = levels.map((l) => l.position);
    // Above goes last; below takes the lowest spot and lifts the rest. A home
    // without levels has its rooms on a ground floor at 0.
    const position = where === "above" ? undefined : heights.length ? Math.min(...heights) : 0;
    const added = await attempt(() => api.createPlace({ parentId: home.id, kind: "level", name, position }));
    if (!added) return;
    climb = where === "above" ? 1 : -1;
    app.homeLevel = added.id;
    selected = null;
    app.changed();
  }

  /**
   * Renames a level from the level stack. A home without levels shows its
   * rooms on a ground floor that isn't saved yet: naming it saves it as the
   * home's first level. Adding a first level to a home with rooms makes a
   * "Ground floor" for them too, so that one takes the name and the new,
   * empty one goes.
   */
  async function renameLevel(id: string, name: string) {
    const saved = levels.find((l) => l.id === id);
    if (saved) return rename(saved, name);
    if (id !== "" || !home) return;
    const named = await attempt(async () => {
      const added = await api.createPlace({ parentId: home.id, kind: "level", name });
      const ground = (await api.places()).find((p) => p.kind === "level" && p.parentId === home.id && p.id !== added.id);
      if (ground) {
        await api.deletePlace(added.id);
        await api.updatePlace(ground.id, { name });
      }
      return ground?.id ?? added.id;
    });
    if (!named) return;
    app.homeLevel = named;
    app.changed();
  }

  function keys(event: KeyboardEvent, onEnter: () => void, onEscape: () => void) {
    if (event.key === "Enter") {
      event.preventDefault();
      onEnter();
    } else if (event.key === "Escape") {
      event.preventDefault();
      onEscape();
    }
  }

  /** The selected room's name field, for renaming it from the keyboard. */
  let nameField = $state<HTMLInputElement>();

  /** Goes to the level above (1) or below (-1), if there is one. */
  function stepLevel(by: 1 | -1) {
    const at = levels.findIndex((l) => l.id === levelId);
    const next = at < 0 ? undefined : levels[at + by];
    if (next) showLevel(next.id);
  }

  /**
   * Keys on Home: E opens the plan editor, Page Up and Page Down change level.
   * In the editor N adds a room, Z a zone to the selected room, Enter renames
   * the selected room or zone, Delete removes it and Ctrl+Enter (⌘↩ on a Mac)
   * is done. Escape steps back out of whatever is
   * open. The arrow keys that move rooms are the house's (see House.svelte).
   */
  function onkeydown(event: KeyboardEvent) {
    if (event.defaultPrevented || event.altKey) return;
    if (event.key === "Escape") return stepBack(event);
    const target = event.target as HTMLElement;
    if (target.closest("input, textarea, select, [contenteditable]")) return;
    if (gallery || incoming || grab || board.arranging) return;
    const mod = modHeld(event);
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    // Enter on a button or link is that button's own.
    const onControl = !!target.closest("button, a");
    let handled = true;
    if (key === "PageUp" && !mod) stepLevel(1);
    else if (key === "PageDown" && !mod) stepLevel(-1);
    else if (!editing) {
      if (key === "e" && !mod && !event.shiftKey) startEditing();
      else handled = false;
    } else if (key === "n" && !event.shiftKey) {
      if (rooms.length > 0) startRoom();
    } else if (key === "z" && !mod && !event.shiftKey && pickedRoom) {
      void addZone();
    } else if (key === "f" && !mod && !event.shiftKey && picked) {
      if (painting) painting = false;
      else brush(false);
    } else if (key === "x" && !mod && !event.shiftKey && painting) {
      erasing = !erasing;
    } else if (key === "Enter" && mod) stopEditing();
    else if ((key === "Enter" || key === "F2") && !mod && picked && !onControl) {
      nameField?.focus();
      nameField?.select();
    } else if ((key === "Enter" || key === "F2") && !mod && !picked && !onControl) renamingLevel = levelId ?? ""; else if ((key === "Delete" || key === "Backspace") && !mod && picked) remove(picked);
    else handled = false;
    if (handled) event.preventDefault();
  }

  function stepBack(event: KeyboardEvent) {
    if ((event.target as HTMLElement).closest("input, textarea, select")) return;
    if (scans.panel) {
      scans.close();
    } else if (pickedPiece) {
      pickedPiece = null;
    } else if (gallery) {
      gallery = false;
    } else if (incoming) {
      incoming = null;
      gallery = true;
    } else if (grab) {
      grab = null;
    } else if (board.arranging) {
      board.arranging = false;
    } else if (editing) {
      if (painting) painting = false;
      else if (picked?.kind === "zone") selected = picked.parentId;
      else if (selected) selected = null;
      else stopEditing();
    } else if (focus) {
      app.homeRoom = null;
    }
  }

  /** Levels slide past each other: the new one comes from the way you went. */
  function slide(_node: Element, { dir, entering }: { dir: number; entering: boolean }) {
    return {
      duration: 450,
      easing: cubicOut,
      css: (t: number, u: number) =>
        `transform: translateY(${(entering ? -dir : dir) * u * 80}px); opacity: ${entering ? t : t * t}`,
    };
  }
</script>
<svelte:window {onkeydown} {onresize} onpointermove={(e) => incoming && follow(e)} onpointerup={land} />

<div class="home" class:editing class:arranging={board.arranging} class:resizing>
  {#if empty}
    <FirstRun ondraw={startEditing} onscans={chooseRoomScans} dropping={scansOver} making={scans.making} />
  {:else}
    <div class="board" bind:this={boardEl} bind:clientWidth={boardW} bind:clientHeight={boardH}>
      {#if board.arranging}
        <!-- The grid's cells, so you can see where things will land. -->
        <div class="slots" aria-hidden="true" transition:fade={{ duration: 200 }}>
          {#each { length: ROWS } as _, y (y)}
            {#each { length: COLS } as _, x (x)}
              {@const box = boxOf({ x, y, w: 1, h: 1 })}
              <span
                class="slot"
                style:left="{box.left}px"
                style:top="{box.top}px"
                style:width="{box.width}px"
                style:height="{box.height}px"
              ></span>
            {/each}
          {/each}
        </div>
      {/if}

      {#if landing}
        <div
          class="landing"
          class:blocked={!landing.ok}
          style:left="{landing.box.left}px"
          style:top="{landing.box.top}px"
          style:width="{landing.box.width}px"
          style:height="{landing.box.height}px"
          aria-hidden="true"
        ></div>
      {/if}

      {#each shown as widget (widget.kind)}
        {#if !editing || widget.kind === "house"}
          {@const box = boxFor(widget)}
          <!-- While arranging, a widget is a thing you pick up: it takes focus,
               the arrow keys and the pointer. -->
          <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
          <section
            class="tile kind-{widget.kind}"
            class:held={grab?.kind === widget.kind}
            class:going={going.has(widget.kind)}
            class:giving={!!way?.shrunk.includes(widget.kind)}
            class:card={widget.kind !== "house"}
            style:left="{box.left}px"
            style:top="{box.top}px"
            style:width="{box.width}px"
            style:height="{box.height}px"
            aria-label={WIDGETS[widget.kind].name}
            tabindex={board.arranging ? 0 : undefined}
            onpointerdown={(e) => startGrab(e, widget, null)}
            onpointermove={moveGrab}
            onpointerup={endGrab}
            onpointercancel={() => (grab = null)}
            onkeydown={(e) => nudge(e, widget)}
            in:scale={{ start: board.added === widget.kind ? 0.9 : 1, duration: 260, easing: cubicOut }}
            out:fade={{ duration: 150 }}
          >
            {#if widget.kind === "house"}
              {@render houseTile()}
            {:else}
              <div class="content">{@render widgetBody(widget.kind, box)}</div>
            {/if}
            {#if going.has(widget.kind)}
              {@const tag = tagIn(widget)}
              {#if tag}
                <span
                  class="going-tag label"
                  style:left="{tag.left}px"
                  style:top="{tag.top}px"
                  transition:fade={{ duration: 120 }}><Icon name="close" size={11} stroke={2.4} />Back to the gallery</span
                >
              {/if}
            {/if}
            {#if board.arranging}
              {#if widget.kind !== "house"}
                <button
                  class="remove"
                  title="Remove {WIDGETS[widget.kind].name}"
                  aria-label="Remove {WIDGETS[widget.kind].name}"
                  onclick={() => board.remove(widget.kind)}><Icon name="close" size={12} stroke={2.4} /></button
                >
              {/if}
              {#each CORNERS as corner (corner)}
                <i
                  class="grip {corner}"
                  class:active={grab?.kind === widget.kind && grab.corner === corner}
                  onpointerdown={(e) => startGrab(e, widget, corner)}
                  aria-hidden="true"
                ></i>
              {/each}
            {/if}
          </section>
        {/if}
      {/each}

      {#if onboarding && !editing}
        {@const box = boxOf(stepsCells)}
        <section
          class="tile card"
          aria-label="First steps"
          style:left="{box.left}px"
          style:top="{box.top}px"
          style:width="{box.width}px"
          style:height="{box.height}px"
          in:fade={{ duration: 200 }}
        >
          <FirstSteps
            rooms={overview?.roomCount ?? 0}
            holders={places.filter((p) => p.kind === "furniture" || p.kind === "container").length}
            items={overview?.itemCount ?? 0}
            room={roomIds.length === 1 ? roomIds[0] : null}
            ondraw={startEditing}
            compact={box.height < 420}
          />
        </section>
      {/if}
    </div>

    {#if editing}
      <div class="toolbar">
        <!-- Rooms are added on the plan itself, on the spare tile beside the others. -->
        {#if picked && !addingRoom}
          {#key picked.id}
            <div class="group">
              <input
                class="field"
                bind:this={nameField}
                value={picked.name}
                aria-label={picked.kind === "zone" ? "Zone name" : "Room name"}
                onchange={(e) => rename(picked, e.currentTarget.value)}
                onkeydown={(e) =>
                  keys(
                    e,
                    () => e.currentTarget.blur(),
                    () => {
                      e.currentTarget.value = picked.name;
                      e.currentTarget.blur();
                    },
                  )}
              />
              {#if picked.kind === "room"}
                <RoomColour color={picked.color} onchange={(color) => recolor(picked, color)} />
              {/if}
              {#if levels.length > 1 && picked.kind === "room"}
                <select
                  class="field"
                  value={picked.levelId}
                  aria-label="Level"
                  onchange={(e) => moveToLevel(picked, e.currentTarget.value)}
                >
                  {#each [...levels].reverse() as l (l.id)}
                    <option value={l.id}>{l.name}</option>
                  {/each}
                </select>
              {/if}
              <button
                class="btn icon"
                title="Delete {picked.name} ({keyName('delete')})"
                aria-label="Delete {picked.name}"
                aria-keyshortcuts={ariaShortcut(["delete"])}
                onclick={() => remove(picked)}
              >
                <Icon name="trash" />
              </button>
              <!-- An open-plan room is split into zones, like its kitchen and living area. -->
              <button class="btn" title="Add a zone to {pickedRoom?.name} (Z)" aria-keyshortcuts="Z" onclick={addZone}>
                <Icon name="plus" />Add zone
              </button>
            </div>
            <!-- Shapes to start from, then corners free or square, and floor painted on and off. -->
            <div class="group shapes" role="group" aria-label="Shape of {picked.name}">
              {#each SHAPES as kind (kind)}
                <button
                  class="btn icon shape"
                  class:on={pickedShape === kind}
                  title="Make {picked.name} {SHAPE_WORDS[kind].a}"
                  aria-label={SHAPE_WORDS[kind].name}
                  aria-pressed={pickedShape === kind}
                  onclick={() => reshapeAs(kind)}
                >
                  <svg viewBox="0 0 16 16" aria-hidden="true"><polygon points={SHAPE_WORDS[kind].icon} /></svg>
                </button>
              {/each}
              <span class="split" aria-hidden="true"></span>
              <button
                class="btn toggle"
                class:on={freeCorners}
                aria-pressed={freeCorners}
                title="Move a corner on its own, at any angle (or hold {keyName('alt')} while dragging one)"
                onclick={() => (freeCorners = !freeCorners)}>Free corners</button
              >
              <!-- Floor mode: a brush that adds floor, or takes it away. -->
              <button
                class="btn toggle"
                class:on={painting && !erasing}
                aria-pressed={painting && !erasing}
                aria-keyshortcuts="F"
                title="Add floor to {picked.name} by dragging over the plan (F)"
                onclick={() => brush(false)}>Add floor</button
              >
              <button
                class="btn toggle"
                class:on={painting && erasing}
                aria-pressed={painting && erasing}
                class:removing={painting && erasing}
                title="Take floor away from {picked.name} by dragging over it"
                onclick={() => brush(true)}>Remove floor</button
              >
            </div>
          {/key}
        {:else if level && !addingRoom}
          {#key level.id}
            <div class="group">
              <input
                class="field"
                value={level.name}
                aria-label="Level name"
                onchange={(e) => rename(level, e.currentTarget.value)}
                onkeydown={(e) => keys(e, () => e.currentTarget.blur(), () => e.currentTarget.blur())}
              />
              <button class="btn icon" title="Delete {level.name}" aria-label="Delete {level.name}" onclick={() => remove(level)}>
                <Icon name="trash" />
              </button>
            </div>
          {/key}
        {/if}

        <!-- Done stays quiet: the accent is for adding a room, on the spare tile. -->
        <button
          class="btn done"
          onclick={stopEditing}
          title="Done ({shortcut(['esc'])})"
          aria-keyshortcuts={ariaShortcut(["mod", "enter"])}>Done</button
        >
      </div>
      <div class="hints">
        <p class="hint">
          {#if painting && picked}
            Click another room to change its floor instead. Done on the plan, or {keyName("esc")}, ends floor mode.
          {:else}
            Drag a room to move it, and a wall or corner to resize it; hold {keyName("alt")} to move a corner on its own, at
            any angle. Pick a room for shapes to start from, or Add floor and Remove floor to draw it square by square.
            Double-click a wall to add a corner. Click a picked room again to pick its zones.
          {/if}
        </p>
        <p class="keys mono" aria-label="Keyboard shortcuts">
          <span><kbd>N</kbd> new room</span>
          {#if pickedRoom && corner === null && !painting}<span><kbd>Z</kbd> new zone</span>{/if}
          {#if picked && !painting}<span><kbd>F</kbd> add floor</span>{/if}
          {#if painting}
            <span><kbd>{cap("alt")}</kbd> hold to {erasing ? "add" : "remove"}</span>
            <span><kbd>X</kbd> {erasing ? "add" : "remove"} floor</span>
          {:else if picked && corner !== null}
            <span><kbd>←↑→↓</kbd> move corner</span>
            <span><kbd>{cap("alt")}</kbd><kbd>←↑→↓</kbd> {freeCorners ? "keep square" : "on its own"}</span>
            <span><kbd>{cap("delete")}</kbd> remove corner</span>
          {:else if picked}
            <span><kbd>←↑→↓</kbd> move</span>
            <span><kbd>{cap("shift")}</kbd><kbd>←↑→↓</kbd> resize</span>
            <span><kbd>{cap("enter")}</kbd> rename</span>
            <span><kbd>{cap("delete")}</kbd> delete</span>
          {:else}
            <span><kbd>{cap("enter")}</kbd> rename level</span>
          {/if}
          {#if levels.length > 1}<span><kbd>{cap("pageup")}</kbd><kbd>{cap("pagedown")}</kbd> level</span>{/if}
          <span
            ><kbd>{cap("esc")}</kbd>
            {painting
              ? "end floor mode"
              : picked && corner !== null
                ? "let go"
                : picked?.kind === "zone"
                  ? "back to room"
                  : picked
                    ? "deselect"
                    : "done"}</span
          >
        </p>
      </div>
    {:else if board.arranging}
      <div class="toolbar">
        {#if incoming?.way}
          <p class="hint now" role="status">
            <strong>{WIDGETS[incoming.kind].name}</strong> goes here. {sayWay(incoming.way, false)}
          </p>
        {:else if board.madeRoom}
          <p class="hint now" role="status">
            Made room for <strong>{WIDGETS[board.madeRoom.way.kind].name}</strong>. {sayWay(board.madeRoom.way)}
            <button class="undo" onclick={() => board.undoRoom()}>Undo</button>
          </p>
        {:else}
          <p class="hint">
            Drag widgets to move them, and their corners to resize them. They snap to the grid and can't overlap. Arrow
            keys move the focused one; with {keyName("shift")} they resize it.
          </p>
        {/if}
        <button class="btn" onclick={() => board.reset()}>Reset</button>
        <button class="btn" onclick={() => (gallery = true)}><Icon name="plus" />Add widget</button>
        <button class="btn primary" onclick={() => (board.arranging = false)}>Done</button>
      </div>
    {/if}
  {/if}
</div>

{#if gallery}
  <WidgetGallery onclose={() => (gallery = false)} ondrag={bring} onfull={makeRoomFor} preview={widgetBody} />
{/if}

{#if incoming && incomingBox}
  <div
    class="tile card held incoming"
    style:left="{incoming.x - incomingBox.width / 2}px"
    style:top="{incoming.y - 20}px"
    style:width="{incomingBox.width}px"
    style:height="{incomingBox.height}px"
    aria-hidden="true"
  >
    <div class="content">{@render widgetBody(incoming.kind, incomingBox)}</div>
  </div>
{/if}

<!-- The house, with its levels beside it and its name in the corner. -->
{#snippet houseTile()}
  <div class="stage" class:with-levels={levels.length > 0 || editing} class:stacked={levels.length > 0 || editing}>
    {#if in3d}
      <div class="level-view" data-morph="house">
        <House3D
          levels={levels3d}
          current={levelId ?? ""}
          {focus}
          {pointed}
          hrefs={pieceLinks}
          onpick={pick}
          onclear={() => (app.homeRoom = null)}
          onfail={() => (no3d = true)}
          selected={pickedPiece}
          onselect={(id) => (pickedPiece = id)}
          scanned={scannedPieces}
          onscan={scans.panel ? undefined : scanOf}
          preview={preview3d}
          roomPreview={roomPreview3d}
          overlay={overlay3d}
          aside={scans.panel && scans.panel.step !== "kept" ? scanPanelW + 12 : 0}
          ondropscan={dropScan}
          ondragpanel={(over) => (scanOverPanel = over)}
          onscanfail={(id) => (brokenScans = new Set([...brokenScans, id]))}
        />
        {#if scans.panel}
          {@const target = scans.panel.target}
          <ScanPanel
            bind:width={scanPanelW}
            pieceName={panelPiece}
            roomName={panelRoom}
            pieces={target.kind === "room" ? roomPieces(target.room) : []}
            dropping={scanOverPanel}
          />
        {/if}
      </div>
    {:else}
    {#key levelId}
      <div class="level-view" data-morph="house" in:slide={{ dir: climb, entering: true }} out:slide={{ dir: climb, entering: false }}>
        {#if !overview}
          <!-- Nothing to draw until the plan has loaded. -->
        {:else if rooms.length || editing}
          <House
            {rooms}
            raised={focus ? [focus] : pointed ? [pointed] : []}
            {pins}
            labels="all"
            {focus}
            onpick={pick}
            editing={editing && flatPlan}
            {selected}
            onselect={(id) => (selected = id)}
            {zones}
            onmove={moveRoom}
            onpinmove={movePin}
            {spare}
            spareLit={addingRoom}
            {spareTile}
            bind:pickedCorner={corner}
            bind:this={house}
            {freeCorners}
            {painting}
            {erasing}
            clearTop={editing && painting && picked ? floorBar + 20 : 0}
          />
          {#if editing && rooms.length === 0}
            <form class="first-room" onsubmit={(e) => (e.preventDefault(), addRoom())}>
              <div class="ghost" aria-hidden="true"></div>
              <p class="label">{level?.name ?? "Your home"} has no rooms yet</p>
              <p class="lead">Add the first one to start the plan. You can move and resize it after.</p>
              <div class="group">
                <!-- svelte-ignore a11y_autofocus -->
                <input
                  class="field"
                  bind:value={newRoom}
                  autofocus
                  placeholder="Room name, like Bedroom"
                  aria-label="Name of the first room"
                />
                <button class="btn primary" disabled={!newRoom.trim()}><Icon name="plus" />Add room</button>
              </div>
            </form>
          {/if}
        {:else}
          <div class="empty-level">
            <p>No rooms on {level?.name ?? "this level"} yet.</p>
            <button class="btn" onclick={startEditing}><Icon name="plan" />Draw rooms</button>
          </div>
        {/if}
      </div>
    {/key}
    {/if}

    {#if editing && painting && picked}
      <!-- Floor mode, said where the eye is: what dragging does, the brush's colours, and the way out. -->
      <div class="floor-mode" role="region" aria-label="Floor mode for {picked.name}" bind:offsetHeight={floorBar}>
        <div class="switch" role="group" aria-label="Brush">
          <button class:on={!erasing} aria-pressed={!erasing} onclick={() => (erasing = false)}>Add floor</button>
          <button class:on={erasing} aria-pressed={erasing} onclick={() => (erasing = true)}>Remove floor</button>
        </div>
        <p class="how">{floorHow}</p>
        <button class="btn end" onclick={() => (painting = false)} title="End floor mode ({shortcut(['esc'])})">Done</button>
        <ul class="legend mono" aria-label="What the brush's colours mean">
          {#each [["add", "adds"], ["remove", "removes"], ["cant", "can't, says why"]] as [kind, words] (kind)}
            <li>
              <svg class="swatch {kind}-brush" viewBox="0 0 12 12" aria-hidden="true">
                <rect x="1.5" y="1.5" width="9" height="9" stroke-dasharray="0 3" />
              </svg>{words}
            </li>
          {/each}
          <li><kbd>{cap("alt")}</kbd>hold to swap</li>
        </ul>
      </div>
    {/if}

    {#if levels.length && !editing}
      <LevelStack {levels} {places} current={levelId} onpick={showLevel} />
    {:else if editing}
      <!-- The same stack as on Home, with a spare level above and below for adding one. -->
      <div class="stack-slot">
        <LevelStack
          {levels}
          {places}
          current={levelId}
          onpick={showLevel}
          onadd={addLevel}
          onrename={renameLevel}
          bind:renaming={renamingLevel}
        />
      </div>
    {/if}

    {#if !editing && !board.arranging}
      <div class="corner">
        {#if focus}
          <button class="quiet" onclick={() => (app.homeRoom = null)}>
            <Icon name="expand" />{level ? `All of ${level.name}` : "Whole home"}
          </button>
        {/if}
        <button class="quiet" onclick={startArranging}><Icon name="arrange" />Arrange</button>
        <button class="quiet" onclick={startEditing} title="Edit plan (E)" aria-keyshortcuts="E"><Icon name="plan" />Edit plan</button>
        <a class="quiet" href={paths.places()}>All places</a>
      </div>

      <div class="caption">
        {#if room}
          <div class="room-head">
            <h1>{room.name}</h1>
            <p>{summary}</p>
          </div>
          <div class="pills">
            {#each roomItems.slice(0, PILLS) as item (item.id)}
              <a class="pill" href={paths.item(item.id)}>
                <Thumb src={item.cover} />
                {item.name}
                {#if withinRoom(item.placePath)}<span class="faint">{withinRoom(item.placePath)}</span>{/if}
              </a>
            {/each}
            {#if roomItems.length > PILLS}
              <a class="pill more" href={paths.items(focus)}>{roomItems.length - PILLS} more</a>
            {/if}
          </div>
        {:else}
          <div class="room-head">
            <h1>{level?.name ?? "Your home"}</h1>
            <p>{levelSummary}{rooms.length ? " · Tap a room to look inside" : ""}</p>
          </div>
        {/if}
      </div>
    {/if}
  </div>
{/snippet}

<!-- What each widget shows. `box` is its size on screen, so lists show as many rows as fit. -->
{#snippet widgetBody(kind: WidgetKind, box: { width: number; height: number })}
  {#if kind === "totals"}
    <Totals {overview} {box} />
  {:else if kind === "items" || kind === "rooms"}
    <Figure name={WIDGETS[kind].name} value={overview ? String(kind === "items" ? overview.itemCount : overview.roomCount) : "–"} {box} />
  {:else if kind === "value"}
    <Figure name={WIDGETS[kind].name} value={overview ? money(overview.totalValueCents, overview.currency) : "–"} {box} />
  {:else if kind === "ending"}
    <Ending items={overview?.endingSoon ?? null} {box} />
  {:else if kind === "recent"}
    <Recent items={overview?.recent ?? null} {box} />
  {:else if kind === "warranties"}
    <Warranties {stats} {places} {box} />
  {:else if kind === "rediscover"}
    <Rediscover {stats} {places} {box} />
  {:else if kind === "byroom"}
    <ByRoom {stats} {places} {box} onroom={(id) => (pointed = id)} />
  {:else if kind === "heatmap"}
    <Heatmap {stats} {places} {box} level={levelId} onroom={(id) => (pointed = id)} />
  {:else if kind === "gaps"}
    <Gaps {stats} {places} {box} />
  {:else if kind === "insurance"}
    <Insurance {stats} {places} {box} />
  {/if}
{/snippet}

<!-- The spare tile on the plan: a button to add a room there, then its name. -->
{#snippet spareTile(size: { width: number; height: number })}
  {#if addingRoom}
    <div class="spare-form">
      <!-- svelte-ignore a11y_autofocus -->
      <input
        class="field"
        bind:value={newRoom}
        autofocus
        placeholder="Room name, like Pantry"
        aria-label="Name of the new room"
        onkeydown={(e) => keys(e, addRoom, cancelRoom)}
        onblur={() => {
          if (!newRoom.trim()) cancelRoom();
        }}
      />
      <p class="keys mono"><kbd>{cap("enter")}</kbd> add <kbd>{cap("esc")}</kbd> cancel</p>
    </div>
  {:else}
    <button class="spare-add" onclick={startRoom} title="Add a room here (N)" aria-keyshortcuts="N">
      <Icon name="plus" />{#if size.width >= 110}<span>Add room</span>{/if}
    </button>
  {/if}
{/snippet}



<style>
  /*
   * Home is a board of widgets on a fixed grid (see widgets.ts) that fills
   * the space between the top bar and the dock. Widgets are placed in pixels
   * from their cells, so moving one between cells, or the house opening up
   * for editing, eases from one spot to the other.
   */
  .home {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 16px 24px 0;
  }

  /* On very wide screens the board stops growing, so widgets keep their shape. */
  .board {
    position: relative;
    flex: 1;
    align-self: center;
    width: 100%;
    max-width: 1920px;
    min-height: 360px;
  }

  .tile {
    position: absolute;
    min-width: 0;
    transition:
      left 260ms cubic-bezier(0.2, 0.8, 0.2, 1),
      top 260ms cubic-bezier(0.2, 0.8, 0.2, 1),
      width 260ms cubic-bezier(0.2, 0.8, 0.2, 1),
      height 260ms cubic-bezier(0.2, 0.8, 0.2, 1),
      box-shadow 200ms ease;
  }

  .resizing .tile {
    transition: none;
  }

  /* A held widget follows the pointer and sits above the rest. */
  .tile.held {
    z-index: 5;
    transition: box-shadow 200ms ease;
    box-shadow: 0 18px 40px color-mix(in srgb, var(--shadow) 50%, transparent);
    cursor: grabbing;
  }

  /* The content is clipped to the card, not the card itself: the corner grips
     sit just outside it while arranging. */
  .content {
    height: 100%;
    overflow: hidden;
    border-radius: inherit;
    container-type: size;
  }

  /* Arranging: every widget can be picked up, and nothing inside it reacts. */
  .arranging .tile {
    cursor: grab;
    touch-action: none;
    user-select: none;
  }

  .arranging .tile.kind-house {
    border-radius: var(--radius-l);
    background: var(--bg);
  }

  .arranging .tile .content,
  .arranging .tile .stage {
    pointer-events: none;
  }

  .arranging .tile:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 3px;
  }

  .slots {
    position: absolute;
    inset: 0;
  }

  /* A widget dragged over others: what would go back to the gallery fades
     to red where it is, and what would get smaller lifts a shade. */
  .tile.going {
    background: color-mix(in srgb, var(--danger) 12%, var(--surface-2));
  }

  .tile.going .content {
    opacity: 0.28;
    filter: grayscale(1);
  }

  .tile.giving:not(.kind-house) {
    background: var(--surface-3);
  }

  /* In the part of the widget still showing, above the one that's coming. */
  .going-tag {
    position: absolute;
    z-index: 6;
    translate: -50% -50%;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 5px 9px;
    border-radius: var(--radius);
    background: var(--surface-4);
    color: var(--danger);
    white-space: nowrap;
  }

  .slot {
    position: absolute;
    border-radius: var(--radius);
    background: var(--surface-1);
    transition: background 120ms ease;
  }

  /* Drawn over the other widgets, so it shows even where it can't land. */
  .landing {
    position: absolute;
    z-index: 4;
    border-radius: var(--radius-l);
    background: color-mix(in srgb, var(--accent) 14%, transparent);
    pointer-events: none;
    transition:
      left 120ms ease,
      top 120ms ease,
      width 120ms ease,
      height 120ms ease;
  }

  .landing.blocked {
    background: color-mix(in srgb, var(--danger) 18%, transparent);
  }

  .tile.incoming {
    position: fixed;
    z-index: 50;
    pointer-events: none;
    transition: none;
  }

  /* The corners are the resize handles, drawn like the plan editor's: an L of
     LED dots, lit in the accent under the pointer. */
  .grip {
    --ink: var(--text-strong);
    position: absolute;
    z-index: 2;
    width: 26px;
    height: 26px;
    touch-action: none;
  }

  .grip:hover,
  .grip.active {
    --ink: var(--accent);
  }

  .grip::before,
  .grip::after {
    content: "";
    position: absolute;
    left: 5px;
    top: 5px;
    width: 13px;
    height: 3px;
    background: repeating-linear-gradient(90deg, var(--ink) 0 3px, transparent 3px 5px);
  }

  .grip::after {
    width: 3px;
    height: 13px;
    background: repeating-linear-gradient(180deg, var(--ink) 0 3px, transparent 3px 5px);
  }

  .grip.nw {
    top: -5px;
    left: -5px;
    cursor: nwse-resize;
  }

  .grip.ne {
    top: -5px;
    right: -5px;
    transform: scaleX(-1);
    cursor: nesw-resize;
  }

  .grip.sw {
    bottom: -5px;
    left: -5px;
    transform: scaleY(-1);
    cursor: nesw-resize;
  }

  .grip.se {
    bottom: -5px;
    right: -5px;
    transform: scale(-1, -1);
    cursor: nwse-resize;
  }

  .remove {
    position: absolute;
    z-index: 3;
    top: 8px;
    right: 8px;
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: var(--surface-4);
    color: var(--text);
  }

  .remove:hover {
    background: var(--danger);
    color: var(--accent-ink);
  }

  /* It shows on the widget under the pointer or in focus, so it never sits
     on a figure for long. */
  .remove {
    opacity: 0;
    transition: opacity 120ms ease;
  }

  .tile:hover .remove,
  .tile:focus-within .remove {
    opacity: 1;
  }

  .tile.held .remove {
    opacity: 0;
  }

  /* The house tile: the plan, its levels down the left, links in the top
     right and its name in the bottom left, like a map's legend. */
  .stage {
    position: absolute;
    inset: 0;
    container-type: size;
  }

  .editing .stage {
    border-radius: var(--radius-l);
    background: var(--surface-1);
  }

  .level-view {
    view-transition-name: house;
    position: absolute;
    inset: 0;
  }

  /* The level stack grows with the house, from 44px wide to 72px, so it
     never outweighs it; its codes take the rest of the column. */
  .stage {
    --levels-width: 150px;
  }

  .stage.stacked {
    --stack-width: clamp(44px, min(4.5vw, 16cqh), 72px);
    --levels-width: calc(var(--stack-width) + 44px);
  }

  .with-levels .level-view {
    left: var(--levels-width);
  }

  .corner {
    position: absolute;
    z-index: 2;
    top: 0;
    right: 0;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 4px;
  }

  .caption {
    position: absolute;
    z-index: 2;
    left: 0;
    bottom: 0;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
    max-width: min(60%, 640px);
    pointer-events: none;
  }

  .caption > * {
    pointer-events: auto;
  }

  .room-head p {
    margin-top: 4px;
    font-size: 13px;
    color: var(--muted);
  }

  h1 {
    font-size: 22px;
    font-weight: 600;
    letter-spacing: -0.01em;
  }

  .first-room {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    text-align: center;
    pointer-events: none;
  }

  .first-room > * {
    pointer-events: auto;
  }

  /* A room that isn't there yet: a faint tile in the plan's dots. */
  .ghost {
    width: 200px;
    height: 128px;
    margin-bottom: 16px;
    border-radius: 2px;
    background: radial-gradient(circle, var(--tile-dot) 1.7px, transparent 2.2px) 0 0 / 9px 9px, var(--tile);
    opacity: 0.6;
  }

  .first-room .lead {
    max-width: 320px;
    margin-bottom: 12px;
    font-size: 13px;
    color: var(--muted);
  }

  .first-room .btn.primary,
  .toolbar .btn.primary {
    height: 36px;
  }

  /* The spare tile beside the rooms: all of it is the button. */
  .spare-add {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    width: 100%;
    height: 100%;
    padding: 0;
    border: 0;
    border-radius: 2px;
    background: transparent;
    color: var(--accent);
    font-size: 13px;
    font-weight: 500;
    transition:
      background 0.2s ease,
      color 0.2s ease;
  }

  .spare-add:hover,
  .spare-add:focus-visible {
    background: color-mix(in srgb, var(--accent) 14%, transparent);
    color: var(--text-strong);
  }

  .spare-form {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 8px 8px 6px;
    border-radius: var(--radius);
    background: var(--surface-2);
  }

  .spare-form .field {
    width: 200px;
  }

  .keys {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 11px;
    color: var(--muted);
    white-space: nowrap;
  }

  kbd {
    padding: 1px 5px;
    border-radius: var(--radius-s);
    background: var(--surface-3);
    color: var(--text);
    font: inherit;
  }

  .empty-level {
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    color: var(--muted);
  }

  /* In the editor the stack sits in from the plan's edge, and the level on
     screen keeps its name out beside it. */
  .stack-slot {
    position: absolute;
    top: 0;
    bottom: 0;
    left: 16px;
    width: var(--stack-width);
  }

  .editing .stage.stacked {
    --levels-width: calc(var(--stack-width) + 140px);
  }

  .quiet {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 32px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--radius);
    background: transparent;
    color: var(--faint);
    font-size: 13px;
  }

  .quiet:hover {
    background: var(--surface-2);
    color: var(--text);
  }

  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 12px;
    width: 100%;
  }

  .arranging .toolbar {
    justify-content: flex-end;
  }

  .toolbar .hint.now {
    color: var(--text);
  }

  .undo {
    margin-left: 4px;
    padding: 2px 6px;
    border: 0;
    border-radius: var(--radius-s);
    background: transparent;
    color: var(--accent);
    font: inherit;
    font-weight: 500;
    cursor: pointer;
  }

  .undo:hover {
    background: var(--surface-3);
  }

  .arranging .toolbar .hint {
    flex: 1;
    min-width: 280px;
  }

  .group {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .field {
    height: 36px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--radius);
    background: var(--surface-3);
    font-size: 14px;
  }

  input.field {
    width: 200px;
  }

  .btn.icon {
    width: 36px;
    padding: 0;
    justify-content: center;
  }

  /* The shapes: little outlines, the one the room is lit. */
  .shapes {
    gap: 2px;
  }

  .shape svg {
    width: 16px;
    height: 16px;
    fill: var(--faint);
  }

  .shape:hover svg {
    fill: var(--text);
  }

  .btn.on svg {
    fill: var(--accent);
  }

  .btn.toggle.on {
    background: var(--surface-3);
    color: var(--accent);
  }

  /* Red, like the brush that takes floor away. */
  .btn.toggle.on.removing {
    color: var(--danger);
  }

  .shapes .split {
    width: 10px;
  }

  .shapes .toggle {
    margin-left: 2px;
  }

  .done {
    margin-left: auto;
  }

  /* Floor mode's legend, across the top of the plan, which keeps clear of
     it: the brush, what dragging does, its colours (the same dotted squares
     as the brush), and Done. */
  .floor-mode {
    position: absolute;
    z-index: 3;
    top: 12px;
    left: calc(var(--levels-width) + 12px);
    right: 12px;
    max-width: 880px;
    margin: 0 auto;
    padding: 10px 10px 10px 12px;
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: start;
    gap: 8px 16px;
    border-radius: var(--radius);
    background: var(--surface-2);
    animation: floor-mode-in 0.2s ease-out;
  }

  @keyframes floor-mode-in {
    from {
      opacity: 0;
      translate: 0 -6px;
    }
  }

  .floor-mode .switch {
    grid-row: span 2;
  }

  .floor-mode .end {
    grid-column: 3;
    grid-row: 1 / span 2;
    background: var(--surface-3);
  }

  .floor-mode .switch {
    display: flex;
    gap: 2px;
    padding: 2px;
    border-radius: var(--radius);
    background: var(--surface-1);
  }

  .floor-mode .switch button {
    height: 28px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--radius-s);
    background: none;
    color: var(--muted);
    font-size: 13px;
    font-weight: 500;
  }

  .floor-mode .switch button:hover {
    color: var(--text);
  }

  .floor-mode .switch button.on {
    background: var(--surface-3);
    color: var(--accent);
  }

  .floor-mode .switch button.on:last-child {
    color: var(--danger);
  }

  .floor-mode .how {
    padding-top: 5px;
    font-size: 13px;
    line-height: 1.45;
    color: var(--text-2);
  }

  .floor-mode .legend {
    grid-column: 2;
    margin: 0;
    padding: 0;
    list-style: none;
    display: flex;
    flex-wrap: wrap;
    gap: 6px 14px;
    font-size: 11px;
    color: var(--faint);
  }

  .floor-mode .legend li {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .swatch {
    width: 12px;
    height: 12px;
  }

  .swatch rect {
    stroke-width: 1.5;
    stroke-linecap: round;
    fill-opacity: 0.2;
  }

  .swatch.add-brush rect {
    fill: var(--accent);
    stroke: var(--accent);
  }

  .swatch.remove-brush rect {
    fill: var(--danger);
    stroke: var(--danger);
  }

  .swatch.cant-brush rect {
    fill: var(--muted);
    stroke: var(--muted);
  }

  .hint {
    align-self: flex-start;
    font-size: 12px;
    color: var(--faint);
  }

  /* The hint over the keys, each its own height whatever it says, so the plan holds its size. */
  .hints {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .hints .hint {
    min-height: calc(2 * 1.4em);
  }

  .hints .keys {
    flex-wrap: wrap;
    gap: 4px 14px;
    color: var(--faint);
  }

  .hints .keys span {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  .pills {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .pill {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 40px;
    padding: 0 12px 0 6px;
    border-radius: var(--radius);
    background: var(--surface-2);
    font-size: 13px;
  }

  .pill:hover {
    background: var(--surface-3);
  }

  .pill.more {
    padding: 0 12px;
    color: var(--muted);
  }
</style>
