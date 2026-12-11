<script lang="ts">
  import { tick, untrack } from "svelte";
  import { cubicOut } from "svelte/easing";
  import { board } from "../board.svelte";
  import {
    api,
    type HomeStats,
    type ItemSummary,
    type Overview,
    type Place,
    type PlaceEdit,
    type Point,
    type Rect,
  } from "../api";
  import { app } from "../app.svelte";
  import House, { type HousePin } from "../components/House.svelte";
  import House3D from "../components/House3D.svelte";
  import type { Level3D, Overlay3D, Preview3D, RoomPreview3D } from "../house3d/stage";
  import { METRE, newPieceSpot } from "../house3d/set";
  import { fileNameOf, isModelFile, matchPiece } from "../models/files";
  import { foundOnPlan, MATCHES } from "../models/room";
  import ModelPanel from "../models/ModelPanel.svelte";
  import { models, type ModelHouse, type ModelTarget } from "../models/models.svelte";
  import FirstRun from "../components/FirstRun.svelte";
  import FirstSteps from "../components/FirstSteps.svelte";
  import Icon from "../components/Icon.svelte";
  import LevelStack from "../components/LevelStack.svelte";
  import RoomColour from "../components/RoomColour.svelte";
  import Thumb from "../components/Thumb.svelte";
  import WidgetBoard from "../components/WidgetBoard.svelte";
  import { money, nameList, plural, withinRoom } from "../format";
  import { firstRun } from "../firstRun.svelte";
  import { drawn } from "../motion";
  import {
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
  import { adoptEdits, mergeEdits, pinEdit, reshapeEdits, showEdits, toLevelEdits } from "../planEdits";
  import { ariaShortcut, cap, keyName, modHeld, shortcut } from "../platform";
  import { paths } from "../router.svelte";
  import { WIDGETS, type WidgetKind } from "../widgets";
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
  /** The board of widgets, for Escape to step back out of what it has open. */
  let widgetBoard = $state<ReturnType<typeof WidgetBoard>>();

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
    void models.load();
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
  /** Models that wouldn't load: their pieces stay blocks. */
  let brokenModels = $state<Set<string>>(new Set());
  const levels3d = $derived.by((): Level3D[] => {
    if (no3d) return [];
    const list = levels.length ? levels.map((l) => l.id) : [null];
    return list.map((id) => {
      const rs = layoutRooms(places, id);
      const zs = layoutZones(places, rs);
      const ps = layoutPins(places, rs, zs).flatMap((pin) => {
        const place = places.find((p) => p.id === pin.id);
        if (!place || pin.placed === false) return [];
        const model = brokenModels.has(pin.id) ? undefined : models.byPlace[pin.id];
        const withModel = model
          ? {
              size: [model.width * METRE, model.depth * METRE, model.height * METRE] as [number, number, number],
              model: { url: api.fileUrl(model.light), turn: model.turn },
            }
          : {};
        return [{ id: pin.id, roomId: pin.roomId, x: pin.x, y: pin.y, name: place.name, ...withModel }];
      });
      // Rooms' models, where they've been lined up on the plan.
      const roomModels = rs.flatMap((r) => {
        const model = brokenModels.has(r.id) ? undefined : models.byPlace[r.id];
        if (!model?.outline || !model.at || model.ceiling == null) return [];
        const { at, turn, ceiling, outline } = model;
        return [{ room: r.id, url: api.fileUrl(model.light), at, turn, ceiling, outline }];
      });
      return { id: id ?? "", rooms: rs, zones: zs, pins: ps, roomModels };
    });
  });
  const piecesWithModels = $derived(new Set(Object.keys(models.byPlace)));

  // 3D models of furniture (models/models.svelte.ts): a piece tapped in the set
  // offers "+ Scan"; a model file dropped on a piece, the floor or a room opens
  // the panel with it.
  let pickedPiece = $state<string | null>(null);
  let modelPanelW = $state(0);
  let modelOverPanel = $state(false);
  $effect(() => {
    // Another room, or none: what was picked in the last one goes.
    void focus;
    pickedPiece = null;
  });
  $effect(() => {
    const p = models.panel;
    if (!p) return;
    // The panel belongs to its room; when that room closes, so does the panel.
    const room = modelRoom(p.target);
    if (room && room !== focus && p.step !== "kept") untrack(() => models.close());
  });

  const level3dOf = (room: string) => levels3d.find((l) => l.rooms.some((r) => r.id === room));
  function modelRoom(target: ModelTarget): string | null {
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

  // What room models need to know of the plan, and do to it.
  const modelHouse: ModelHouse = {
    corners: roomCorners,
    pieces: (room) => roomPieces(room).map((p) => ({ id: p.id, name: p.name })),
    roomOf: (piece) => levels3d.flatMap((l) => l.pins).find((p) => p.id === piece)?.roomId ?? null,
    spotOf,
    zoneAt: zoneIn,
    whyNot,
    async reshape(room, corners) {
      const { rect, outline } = footprint(withoutFolds(corners));
      moveRoom(room, rect, outline);
      await flush();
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
    models.house = modelHouse;
    return () => {
      if (models.house === modelHouse) models.house = null;
    };
  });

  function dropModel(paths: string[], target: ModelTarget | { kind: "panel" } | null) {
    const [path] = paths;
    // Several dropped off the rooms: each a room of its own.
    if (paths.length > 1 && target?.kind === "new-room") return void models.addRooms(paths, target.level);
    if (paths.length > 1) app.toast(`One scan at a time: this is ${fileNameOf(path)}.`);
    if (!target) return app.toast("Drop a scan on a room, or on a piece in one.");
    if (target.kind === "panel") return void models.use(path);
    pickedPiece = null;
    if (target.kind === "room") {
      app.homeRoom = target.room;
      const piece = matchPiece(fileNameOf(path), roomPieces(target.room));
      return models.open(target, { path, piece, spot: spotOf(target.room) });
    }
    models.open(target, { path });
  }

  /** "+ Scan" on a piece, or on the room open as a set. */
  function modelOf(id: string) {
    pickedPiece = null;
    if (rooms.some((r) => r.id === id)) models.open({ kind: "room", room: id }, { whole: true });
    else models.open({ kind: "piece", id });
  }

  // Before there are rooms, room models dropped on Home, or chosen, each make
  // their room, with the pieces they found.
  const empty = $derived(!!overview && !(rooms.length || editing || levels.length));
  let modelsOver = $state(false);
  $effect(() => {
    if (!empty) return;
    return api.onFileDrop({
      over: (paths) => (modelsOver = !paths.length || paths.some(isModelFile)),
      leave: () => (modelsOver = false),
      drop: (paths) => {
        modelsOver = false;
        const files = paths.filter(isModelFile);
        if (files.length) void models.addRooms(files, "");
        else if (paths.length) app.toast("Drop room scans: GLB, glTF, OBJ or USDZ files.");
      },
    });
  });
  async function chooseRoomModels() {
    const files = await api.pickModelFiles();
    if (files.length) await models.addRooms(files, "");
  }

  /** The model in the panel, shown in the room before it's kept. */
  const preview3d = $derived.by((): Preview3D | null => {
    const p = models.panel;
    if (!p?.incoming || p.whole) return null;
    const room = modelRoom(p.target);
    if (!room) return null;
    const { width, depth, height } = p.incoming.facts;
    return {
      glb: p.incoming.glb,
      pin: models.piece ?? p.made,
      room,
      at: p.target.kind === "floor" ? p.target.at : p.spot,
      turn: p.turn,
      size: [width, depth, height],
      kept: p.step === "kept",
    };
  });
  /** A room's model in the panel, lined up with its room before it's kept. */
  const roomPreview3d = $derived.by((): RoomPreview3D | null => {
    const p = models.panel;
    const facts = p?.incoming?.facts;
    if (!p?.whole || !p.fit || !facts?.outline || facts.ceiling == null || p.target.kind !== "room") return null;
    const { x, y, turn } = p.fit;
    return { glb: p.incoming!.glb, room: p.target.room, at: { x, y }, turn, ceiling: facts.ceiling, outline: facts.outline, kept: p.step === "kept" };
  });
  /** Over a room's model: its walls, the drawn room's where they differ, the pieces it found that will be kept. */
  const overlay3d = $derived.by((): Overlay3D | null => {
    const p = models.panel;
    const room = models.room;
    if (!p || !room || p.step === "kept") return null;
    const outline = p.incoming?.facts.outline;
    if (outline && p.fit) {
      const ghosts = p.found.filter((f) => f.take).map((f) => foundOnPlan(f.piece, p.fit!));
      // Once the model's shape is picked, the drawing's no longer the room's.
      const drawn = p.fit.score < MATCHES && !p.reshape;
      return { room, outline, at: { x: p.fit.x, y: p.fit.y }, turn: p.fit.turn, drawn, ghosts };
    }
    const kept = models.byPlace[room];
    if (p.incoming || !kept?.outline || !kept.at) return null;
    return { room, outline: kept.outline, at: kept.at, turn: kept.turn, drawn: models.keptMatch(room) < MATCHES, ghosts: [] };
  });
  const panelPiece = $derived(models.piece ? (places.find((p) => p.id === models.piece)?.name ?? null) : null);
  const panelRoom = $derived.by(() => {
    const room = models.panel ? modelRoom(models.panel.target) : null;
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
        save([{ id: place.id, plan: { rect: shape.rect } }]);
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

  // Changes to the plan wait a moment, so a drag is saved once it settles,
  // and then go together: all of them are saved, or none are.
  const pending = new Map<string, PlaceEdit>();
  let saving: ReturnType<typeof setTimeout> | undefined;

  function save(edits: PlaceEdit[]) {
    mergeEdits(pending, edits);
    clearTimeout(saving);
    saving = setTimeout(flush, 250);
  }

  function flush(): Promise<unknown> {
    clearTimeout(saving);
    if (!pending.size) return Promise.resolve();
    const edits = [...pending.values()];
    pending.clear();
    return api.editPlaces(edits).catch((error) => {
      app.fail(error);
      app.changed();
    });
  }

  // Nothing waits behind the screen once it's gone.
  $effect(() => () => void flush());

  /** A room or zone moved or reshaped: its zones and furniture go with it, or stay inside it. */
  function moveRoom(id: string, rect: Rect, outline: Point[] | null) {
    const area = rooms.find((r) => r.id === id) ?? zones.find((z) => z.id === id);
    if (!area) return;
    const edits = reshapeEdits(places, id, area, { rect, outline });
    showEdits(places, edits);
    save(edits);
  }

  /** Furniture dragged on the plan: dropped in a zone, it goes in that zone; outside them, in the room. */
  async function movePin(id: string, pin: Point) {
    const place = places.find((p) => p.id === id);
    if (!place) return;
    const edit = pinEdit(place, pin, zones);
    showEdits(places, [edit]);
    save([edit]);
    if (edit.parentId) {
      await flush();
      app.changed();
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
      // Furniture already standing there goes into the zone.
      await api.editPlaces([{ id: zone.id, plan: { rect } }, ...adoptEdits(places, { id: zone.id, roomId: room.id, rect })]);
      return zone;
    });
    if (!added) return;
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
    // Its spot may be taken on the other level; then it goes beside the
    // rooms there, keeping its size, and its zones and furniture go with it.
    const moved = await attempt(async () => (await api.editPlaces(toLevelEdits(places, place, parentId)), true));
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
  /** Every room on every level: with only one, placing furniture starts in it. */
  const roomIds = $derived(places.filter((p) => p.kind === "room").map((p) => p.id));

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
   * home's first level, holding those rooms.
   */
  async function renameLevel(id: string, name: string) {
    const saved = levels.find((l) => l.id === id);
    if (saved) return rename(saved, name);
    if (id !== "" || !home) return;
    const named = await attempt(async () => (await api.nameGroundFloor(home.id, name)).id);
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
    if (widgetBoard?.busy() || board.arranging) return;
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
    if (models.panel) {
      models.close();
    } else if (pickedPiece) {
      pickedPiece = null;
    } else if (widgetBoard?.stepBack()) {
      // The board closed what it had open.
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
<svelte:window {onkeydown} />

<div class="home" class:editing class:arranging={board.arranging}>
  {#if empty}
    <FirstRun ondraw={startEditing} onmodels={chooseRoomModels} dropping={modelsOver} making={models.making} />
  {:else}
    <WidgetBoard bind:this={widgetBoard} {editing} {onboarding} house={houseTile} body={widgetBody} steps={firstSteps} />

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
    {/if}
  {/if}
</div>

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
          withModels={piecesWithModels}
          onmodel={models.panel ? undefined : modelOf}
          preview={preview3d}
          roomPreview={roomPreview3d}
          overlay={overlay3d}
          aside={models.panel && models.panel.step !== "kept" ? modelPanelW + 12 : 0}
          ondropmodel={dropModel}
          ondragpanel={(over) => (modelOverPanel = over)}
          onmodelfail={(id) => (brokenModels = new Set([...brokenModels, id]))}
        />
        {#if models.panel}
          {@const target = models.panel.target}
          <ModelPanel
            bind:width={modelPanelW}
            pieceName={panelPiece}
            roomName={panelRoom}
            pieces={target.kind === "room" ? roomPieces(target.room) : []}
            dropping={modelOverPanel}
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

<!-- The first steps, beside the house until the first thing is added. -->
{#snippet firstSteps(box: { width: number; height: number })}
  <FirstSteps
    rooms={overview?.roomCount ?? 0}
    holders={places.filter((p) => p.kind === "furniture" || p.kind === "container").length}
    items={overview?.itemCount ?? 0}
    room={roomIds.length === 1 ? roomIds[0] : null}
    ondraw={startEditing}
    compact={box.height < 420}
  />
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

  /* While arranging, nothing on the house's tile reacts: the tile is picked up. */
  .arranging .stage {
    pointer-events: none;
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
