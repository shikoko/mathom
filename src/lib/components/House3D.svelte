<!-- Home's house in 3D. From afar it's the plan, flat, with the rooms' names out on the rails
     like the SVG house, and rooms with a shape scan show it, cut low; tap a room and it opens up
     as a set, seen from the front with the wall on your side gone (house3d/stage.ts). Either
     comes closer with the wheel, a pinch or + and -, and slides once close with the right button
     or Shift (house3d/hands.ts). A room with a splat scan shows as scanned in its set, and Look
     around steps inside it: drag to look, tap a name to turn to it; one with a shape scan too
     can show that instead. three.js is loaded with it, only when Home shows the house. -->
<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { cubicInOut } from "svelte/easing";
  import { Tween } from "svelte/motion";
  import { app } from "../app.svelte";
  import { layoutRails, railLine, type RailSpot } from "../callouts";
  import "./callouts.css";
  import type { Anchor3D, HouseStage, Level3D, Overlay3D, Preview3D, RoomPreview3D, Theme } from "../house3d/stage";
  import type { ModelTarget, ScanShows } from "../models/panel";
  import { Hands } from "../house3d/hands";
  import { wheelFactor, ZOOM } from "../house3d/zoom";
  import HouseCorner from "./HouseCorner.svelte";
  import HouseDropTag from "./HouseDropTag.svelte";
  import ModelChip from "./ModelChip.svelte";
  import { TILT_RANGE } from "../plan";
  import { theme } from "../theme.svelte";
  import { customThemes } from "../theming/custom.svelte";

  interface Props {
    levels: Level3D[];
    /** The level in view ("" for a home without levels). */
    current: string;
    /** The room open as a set. */
    focus: string | null;
    /** A room pointed at from elsewhere on Home, lit up under the pointer's colour. */
    pointed?: string | null;
    /** Where each piece of furniture's name leads. */
    hrefs?: Record<string, string>;
    onpick: (roomId: string) => void;
    onclear: () => void;
    /** 3D can't be drawn here; the caller shows the SVG house instead. */
    onfail: () => void;
    /** The piece picked in the set, which offers to take a model. */
    selected?: string | null;
    onselect?: (id: string | null) => void;
    /** Pieces that have a model. */
    withModels?: Set<string>;
    /** "+ Scan" on a piece. */
    onmodel?: (id: string) => void;
    /** A model shown before it's kept. */
    preview?: Preview3D | null;
    /** A room's model shown before it's kept. */
    roomPreview?: RoomPreview3D | null;
    /** Lines and boxes over a room's model. */
    overlay?: Overlay3D | null;
    /** Room kept clear on the right, for a panel over the house. */
    aside?: number;
    /** A model file dropped on the house: on a piece, its floor, a room, or the panel. */
    ondropmodel?: (paths: string[], target: ModelTarget | { kind: "panel" } | null) => void;
    /** A model file is over the panel. */
    ondragpanel?: (over: boolean) => void;
    /** A piece's model couldn't be loaded. */
    onmodelfail?: (id: string) => void;
    /** Which of a room's shape and look scans shows, and the rooms that show their shape. */
    scans?: ScanShows;
    /** The house fills its tile: the camera's inside a room's scan, or has come close (bound). */
    covered?: boolean;
  }

  let {
    levels,
    current,
    focus,
    pointed = null,
    hrefs = {},
    onpick,
    onclear,
    onfail,
    selected = null,
    onselect,
    withModels = new Set(),
    onmodel,
    preview = null,
    roomPreview = null,
    overlay = null,
    aside = 0,
    ondropmodel,
    ondragpanel,
    onmodelfail,
    scans,
    covered = $bindable(false),
  }: Props = $props();

  /** Narrower than this, the names stay off the stage. */
  const RAILS_FROM = 420;
  const RAIL_EDGE = 16;
  const RAIL_GAP = 8;

  let host = $state<HTMLDivElement>();
  let canvas = $state<HTMLCanvasElement>();
  let width = $state(0);
  let height = $state(0);
  let stage = $state.raw<HouseStage | null>(null);
  let anchors = $state.raw<Map<string, Anchor3D>>(new Map());
  let settled = $state(true);
  /** The house is being turned by hand, or a set zoomed. */
  let turning = $state(false);
  /** The room on show has a splat scan. */
  let scan = $state(false);
  /** The camera's inside the room on show's scan, and how close it has come to the set: 1 as framed. */
  let inside = $state(false);
  let zoom = $state(1);
  let hot = $state<string | null>(null);
  let hotPart = $state<string | null>(null);
  /** The piece under the pointer in the set. */
  let overPiece = $state<string | null>(null);
  let pressed = false;
  let turned = false;
  let readTheme: ((host: HTMLElement) => Theme) | null = null;

  const level = $derived(levels.find((l) => l.id === current) ?? levels[0]);
  /** The room on show has a shape scan and a look. */
  const both = $derived(!!focus && (level?.roomModels ?? []).filter((r) => r.room === focus).length > 1);

  interface Call {
    key: string;
    name: string;
    code: string;
    kind: "room" | "zone" | "piece";
    lit: boolean;
  }

  /** What gets a name: every room on the level; in a set, the room, its zones and its furniture. */
  const list = $derived.by((): Call[] => {
    if (!level) return [];
    const code = (id: string) => String(level.rooms.findIndex((r) => r.id === id) + 1).padStart(2, "0");
    const room = focus ? level.rooms.find((r) => r.id === focus) : undefined;
    if (!room) return level.rooms.map((r) => ({ key: r.id, name: r.name, code: code(r.id), kind: "room", lit: false }));
    return [
      { key: room.id, name: room.name, code: code(room.id), kind: "room", lit: true },
      ...level.zones.filter((z) => z.roomId === room.id).map((z): Call => ({ key: z.id, name: z.name, code: "", kind: "zone", lit: false })),
      ...level.pins.filter((p) => p.roomId === room.id).map((p): Call => ({ key: p.id, name: p.name, code: "", kind: "piece", lit: false })),
    ];
  });

  let measuredWidths = $state<Record<string, number>>({});
  /** The width the house has, left of a panel over it. */
  const open = $derived(Math.max(0, width - aside));
  const railMost = $derived(open * 0.24);
  const railWidth = $derived(
    open < RAILS_FROM
      ? 0
      : Math.min(
          Math.max(64, ...list.map((c) => (measuredWidths[c.key] ?? c.name.length * 7.6 + (c.code ? 30 : 0)) + RAIL_EDGE + RAIL_GAP)),
          railMost,
        ),
  );

  // While Home is still laying itself out (as it opens, or as the window or
  // a panel changes size), the names wait: they come once it has held still.
  let steady = $state(false);
  $effect(() => {
    void [width, height, open, railWidth];
    steady = false;
    const timer = setTimeout(() => (steady = true), 250);
    return () => clearTimeout(timer);
  });

  /** The names are out: the house is at rest, or being turned by hand or zoomed (they stay and their lines follow). */
  const visible = $derived(steady && (settled || turning));

  // The columns are laid out where the camera comes to rest, and held while
  // the house is turned by hand; while the camera moves on its own, the
  // names are put away.
  let spots = $state.raw<Map<string, RailSpot>>(new Map());
  $effect(() => {
    if (!steady || !settled || width === 0 || railWidth === 0) return;
    const seen = list.flatMap((c) => {
      const a = anchors.get(c.key);
      return a?.seen ? [{ id: c.key, x: a.x, y: a.y }] : [];
    });
    // The names keep clear of the buttons in the corner.
    const foot = 36;
    const kept = seen.map((a) => ({ ...a, y: Math.min(a.y, height - foot) }));
    spots = layoutRails(kept, { w: open, h: height - foot }, open / 2, railWidth, !!focus);
  });

  // A name that moves to another row while it's out glides there; names
  // coming back out start in their rows.
  const railY = new Tween<Record<string, number>>({}, { duration: 450, easing: cubicInOut });
  let away = true;
  $effect(() => {
    if (!visible) away = true;
  });
  $effect(() => {
    const next = Object.fromEntries([...spots].map(([id, at]) => [id, at.y]));
    untrack(() => {
      if (away) {
        away = false;
        void railY.set(next, { duration: 0 });
        return;
      }
      const now = railY.current;
      void railY.set(Object.fromEntries(Object.keys(next).map((id) => [id, now[id] ?? next[id]])), { duration: 0 });
      railY.target = next;
    });
  });

  const rails = $derived(
    list.flatMap((c, n) => {
      const at = spots.get(c.key);
      const a = anchors.get(c.key);
      if (!at || !a?.seen) return [];
      const x = at.side < 0 ? railWidth : open - railWidth;
      const y = railY.current[c.key] ?? at.y;
      return [{ ...c, turn: focus ? n : 0, side: at.side, x, y, ax: a.x, ay: a.y, line: railLine(a.x, a.y, at.side, x, y).join(" ") }];
    }),
  );

  onMount(() => {
    let gone = false;
    let made: HouseStage | null = null;
    import("../house3d/stage")
      .then((three) => {
        if (gone || !canvas || !host) return;
        const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
        readTheme = three.readTheme;
        made = new three.HouseStage(canvas, three.readTheme(host), still);
        made.onframe = (frame) => {
          anchors = frame.anchors;
          settled = frame.settled;
          turning = frame.turning;
          scan = frame.scan;
          inside = frame.inside;
          zoom = frame.zoom;
          covered = inside || zoom > 1;
        };
        made.onmodelfail = (id) => onmodelfail?.(id);
        canvas.addEventListener("webglcontextlost", onfail);
        stage = made;
      })
      .catch(() => onfail());
    return () => {
      gone = true;
      made?.dispose();
      stage = null;
    };
  });

  // Rebuilt only when the plan itself changes.
  const shape = $derived(JSON.stringify(levels));
  $effect(() => {
    void shape;
    const s = stage;
    untrack(() => s?.setLevels(levels, current));
  });
  $effect(() => stage?.setCurrent(current));
  $effect(() => stage?.setFocus(focus));
  $effect(() => stage?.setRails(railWidth));
  $effect(() => stage?.resize(width, height, devicePixelRatio));
  $effect(() => stage?.setOrbit(app.orbit.current));
  $effect(() => stage?.setHot(dropRoom ?? hot ?? pointed));
  $effect(() => stage?.setHotPart(hotPart ?? dropOn));
  $effect(() => stage?.setSelected(selected));
  $effect(() => stage?.setPreview(preview));
  $effect(() => stage?.setRoomPreview(roomPreview));
  $effect(() => stage?.setOverlay(overlay));
  $effect(() => stage?.setAside(aside));
  $effect(() => stage?.setShapes(scans?.shapesShown ?? []));
  // A new theme, or a change to the one in use, repaints it once the page has
  // it (the first run is the theme the stage was made with).
  let themedFor: HouseStage | null = null;
  $effect(() => {
    void theme.current;
    void JSON.stringify(customThemes.list);
    const s = stage;
    if (!s || !readTheme) return;
    if (themedFor !== s) {
      themedFor = s;
      return;
    }
    const frame = requestAnimationFrame(() => host && readTheme && s.setTheme(readTheme(host)));
    return () => cancelAnimationFrame(frame);
  });

  const at = (e: MouseEvent) => {
    const r = canvas!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };

  const hands = new Hands();
  function down(e: PointerEvent) {
    if (!stage) return;
    // Shift slides only once close; as framed, it turns as ever.
    const grip = hands.down(e.pointerId, ...at(e), e.button, e.shiftKey && zoom > 1, !inside);
    if (grip === "turn") {
      pressed = true;
      turned = false;
      stage.down(...at(e));
    } else if (grip) {
      // A slide or a pinch: no turn, and no tap when it's let go.
      if (pressed) stage.up();
      pressed = false;
      turned = true;
      canvas!.setPointerCapture(e.pointerId);
    }
  }

  function move(e: PointerEvent) {
    if (!stage) return;
    const slid = hands.move(e.pointerId, ...at(e));
    if (slid) {
      stage.slideBy(slid.dx, slid.dy);
      if (slid.zoom !== 1) stage.zoomBy(slid.zoom, slid.x, slid.y, true);
      return;
    }
    if (pressed) {
      // Let go outside the house before it started turning.
      if (e.buttons === 0) return up(e);
      const { turned: moved, orbit } = stage.move(...at(e), TILT_RANGE);
      if (moved && !canvas!.hasPointerCapture(e.pointerId)) canvas!.setPointerCapture(e.pointerId);
      if (orbit) void app.orbit.set(orbit, { duration: 0 });
      return;
    }
    const id = stage.pick(...at(e));
    // The set you're looking at doesn't light up under the pointer.
    hot = id === focus ? null : id;
    overPiece = focus ? stage.pickPiece(...at(e)) : null;
  }

  function up(e: PointerEvent) {
    hands.up(e.pointerId);
    if (!stage || !pressed) return;
    pressed = false;
    if (stage.up()) {
      turned = true;
      return;
    }
    const piece = focus ? stage.pickPiece(...at(e)) : null;
    if (piece && inside) stage.faceInside(piece);
    if (piece) return onselect?.(piece === selected ? null : piece);
    const id = stage.pick(...at(e));
    if (id && id === focus) return onselect?.(null);
    if (id) onpick(id);
    // Inside a scan, all round is the room; up close, a tap off it goes back to the whole room (or home) first.
    else if (!inside) zoom !== 1 ? stage.zoomReset() : focus && onclear();
  }

  // The wheel, or a pinch on a trackpad, comes closer towards the pointer.
  $effect(() => {
    const c = canvas;
    const wheel = (e: WheelEvent) => {
      if (inside || !stage) return;
      e.preventDefault();
      stage.zoomBy(wheelFactor(e, height), ...at(e));
    };
    c?.addEventListener("wheel", wheel, { passive: false });
    return () => c?.removeEventListener("wheel", wheel);
  });

  const label = "Your home. Tap a room to look inside; drag to turn it, scroll or pinch to zoom.";
  /**
   * Escape steps out of a scan first, then (with no piece picked or panel
   * open) back to the whole room or home; + and - come closer and go further, 0 back.
   */
  function keys(e: KeyboardEvent) {
    if (e.key === "Escape" && inside) return (e.stopPropagation(), stage?.setInside(false));
    if (inside || e.ctrlKey || e.metaKey || e.altKey) return;
    if ((e.target as HTMLElement).closest("input, textarea, select, [contenteditable], dialog, [role='dialog']")) return;
    const by = { "+": ZOOM.step, "=": ZOOM.step, "-": 1 / ZOOM.step, _: 1 / ZOOM.step }[e.key];
    const back = zoom !== 1 && (e.key === "0" || (e.key === "Escape" && !selected && !aside));
    if (by) stage?.zoomBy(by);
    else if (back) (e.stopPropagation(), stage?.zoomReset());
    else return;
    e.preventDefault();
  }

  /** Inside a scan, a name tapped turns the eye to it (and picks a piece) instead of going on. */
  function lookAt(e: MouseEvent, c: Call) {
    if (!inside) return;
    e.preventDefault();
    stage?.faceInside(c.key);
    if (c.kind === "piece") onselect?.(c.key);
  }

  // "+ Scan" by a piece: the one picked, or one whose name is pointed at
  // (it stays a moment, to reach it).
  let lingering = $state<string | null>(null);
  let linger: ReturnType<typeof setTimeout> | undefined;
  function nameOver(id: string | null) {
    clearTimeout(linger);
    if (id) lingering = id;
    else linger = setTimeout(() => (lingering = null), 1400);
  }
  const chipFor = $derived(focus && settled ? (lingering ?? selected) : null);
  const chip = $derived.by(() => {
    const a = chipFor ? anchors.get(chipFor) : undefined;
    return a?.seen && chipFor && list.some((c) => c.key === chipFor) ? { id: chipFor, x: a.x, y: a.y } : null;
  });

  // Model files dragged over the house: what they'd land on (HouseDropTag).
  let dragging = $state(false);
  let target = $state.raw<ModelTarget | { kind: "panel" } | null>(null);
  const dropOn = $derived(dragging && target?.kind === "piece" ? target.id : null);
  const dropRoom = $derived(dragging && target?.kind === "room" ? target.room : null);

  const nameOf = (id: string) => level?.pins.find((p) => p.id === id)?.name ?? "";
  const roomName = (id: string) => level?.rooms.find((r) => r.id === id)?.name ?? "";
</script>

{#snippet mark(kind: Call["kind"])}
  <span class="code" aria-hidden="true">
    <svg class="mark" viewBox="0 0 10 10">
      {#if kind === "zone"}<path d="M5 1l4 4-4 4-4-4z" />{:else}<rect x="1.5" y="1.5" width="7" height="7" />{/if}
    </svg>
  </span>
{/snippet}

<svelte:window onkeydowncapture={keys} />

<div class="house3d" class:close={zoom > 1} bind:this={host} bind:clientWidth={width} bind:clientHeight={height}>
  <canvas
    bind:this={canvas}
    class:pointing={!!hot || !!overPiece}
    aria-label={inside
      ? "Inside the room, as scanned. Drag to look around."
      : focus
        ? "The room as a set. Drag to see it from another side; scroll or pinch to zoom."
        : label}
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={(e) => {
      hands.up(e.pointerId);
      pressed = false;
      stage?.up();
    }}
    onpointerleave={() => {
      if (!pressed) hot = overPiece = null;
    }}
    ondblclick={() => !focus && !turned && (app.resetOrbit(), stage?.zoomReset())}
    oncontextmenu={(e) => e.preventDefault()}
  ></canvas>

  <!-- Every name measured out of sight, so the rails are as wide as they
       need to be before any name comes out. -->
  <div class="measure" aria-hidden="true">
    {#each list as c (c.key)}
      <span
        class="callout coded"
        class:lit={c.lit}
        bind:offsetWidth={null, (w) => w && measuredWidths[c.key] !== w && (measuredWidths[c.key] = w)}
        >{#if c.kind === "room"}<span class="code">{c.code}</span>{:else}{@render mark(c.kind)}{/if}<span class="label">{c.name}</span></span
      >
    {/each}
  </div>

  {#if railWidth > 0}
    <svg class="leaders" aria-hidden="true">
      {#each rails as c (c.key)}
        <g class="leader" class:shown={visible} class:lit={c.lit} class:hot={hot === c.key || hotPart === c.key} style:--turn={c.turn}>
          <polyline points={c.line} pathLength="1" />
          <!-- Each kind its own mark, the same as the one by its name. -->
          {#if c.kind === "zone"}
            <path class="ring" d="M{c.ax} {c.ay - 5}l5 5-5 5-5-5z" />
          {:else if c.kind === "piece"}
            <rect class="ring" x={c.ax - 3.5} y={c.ay - 3.5} width="7" height="7" />
          {:else}
            <circle class="ring" cx={c.ax} cy={c.ay} r="4" />
          {/if}
          <circle cx={c.ax} cy={c.ay} r="1.6" />
          <circle cx={c.x} cy={c.y} r="2" />
        </g>
      {/each}
    </svg>
    {#each rails as c (c.key)}
      {#if c.kind === "room"}
        <button
          class="callout coded"
          class:left={c.side < 0}
          class:lit={c.lit}
          class:hot={hot === c.key || pointed === c.key}
          class:shown={visible}
          style:left="{c.x + c.side * RAIL_GAP}px"
          style:top="{c.y}px"
          style:max-width="{railMost - RAIL_EDGE - RAIL_GAP}px"
          style:--turn={c.turn}
          aria-pressed={c.lit}
          onpointerenter={() => ((hot = c.key), c.lit && nameOver(c.key))}
          onpointerleave={() => ((hot = null), c.lit && nameOver(null))}
          onfocus={() => ((hot = c.key), c.lit && nameOver(c.key))}
          onblur={() => ((hot = null), c.lit && nameOver(null))}
          onclick={() => onpick(c.key)}><span class="code">{c.code}</span><span class="label">{c.name}</span></button
        >
      {:else if c.kind === "piece" && hrefs[c.key]}
        <a
          class="callout coded"
          class:left={c.side < 0}
          class:hot={hotPart === c.key}
          class:shown={visible}
          href={hrefs[c.key]}
          onclick={(e) => lookAt(e, c)}
          style:left="{c.x + c.side * RAIL_GAP}px"
          style:top="{c.y}px"
          style:max-width="{railMost - RAIL_EDGE - RAIL_GAP}px"
          style:--turn={c.turn}
          onpointerenter={() => ((hotPart = c.key), nameOver(c.key))}
          onpointerleave={() => ((hotPart = null), nameOver(null))}
          onfocus={() => ((hotPart = c.key), nameOver(c.key))}
          onblur={() => ((hotPart = null), nameOver(null))}>{@render mark("piece")}<span class="label">{c.name}</span></a
        >
      {:else}
        <span
          class="callout coded"
          class:left={c.side < 0}
          class:hot={hotPart === c.key}
          class:shown={visible}
          style:left="{c.x + c.side * RAIL_GAP}px"
          style:top="{c.y}px"
          style:max-width="{railMost - RAIL_EDGE - RAIL_GAP}px"
          style:--turn={c.turn}
          aria-hidden={!visible}
          onpointerenter={() => ((hotPart = c.key), c.kind === "piece" && nameOver(c.key))}
          onpointerleave={() => ((hotPart = null), c.kind === "piece" && nameOver(null))}
          onclick={(e) => lookAt(e, c)}
          >{@render mark(c.kind)}<span class="label">{c.name}</span></span
        >
      {/if}
    {/each}
  {/if}

  {#if chip && onmodel}
    <ModelChip
      x={chip.x}
      y={chip.y}
      name={nameOf(chip.id) || roomName(chip.id)}
      has={withModels.has(chip.id)}
      onover={(over) => nameOver(over ? chip.id : null)}
      onclick={() => {
        const id = chip.id;
        // The chip goes with the panel, before the pointer can leave it.
        clearTimeout(linger);
        lingering = null;
        onmodel(id);
      }}
    />
  {/if}

  <HouseDropTag {stage} {canvas} {level} {current} {focus} bind:dragging bind:target {ondropmodel} {ondragpanel} />

  <HouseCorner {stage} {focus} {zoom} {both} {scan} {inside} {scans} aside={aside > 0} />
</div>

<style>
  .house3d {
    position: absolute;
    inset: 0;
    overflow: hidden;
  }

  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    touch-action: none;
    cursor: grab;
  }

  canvas.pointing {
    cursor: pointer;
  }

  canvas:active {
    cursor: grabbing;
  }

  .measure {
    position: absolute;
    top: 0;
    left: 0;
    visibility: hidden;
    pointer-events: none;
  }

  .measure .callout {
    width: max-content;
    clip-path: none;
    transform: none;
  }

  /* Close to a set, the room fills the house: names sit on a backing, so they read over it. */
  .close > .callout::before {
    content: "";
    position: absolute;
    inset: 0 -4px;
    z-index: -1;
    border-radius: var(--radius-s);
    background: color-mix(in srgb, var(--surface-1) 82%, transparent);
  }

  .leaders {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }
</style>
