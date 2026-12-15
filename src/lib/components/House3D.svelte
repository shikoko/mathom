<!-- Home's house in 3D. From afar it's the plan, flat, with the rooms' names out on the rails
     like the SVG house; tap a room and it opens up as a set, seen from the front with the wall
     on your side gone (house3d/stage.ts). A room with a splat scan shows as scanned, and Look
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
  import HouseDropTag from "./HouseDropTag.svelte";
  import Icon from "./Icon.svelte";
  import SetScanBar from "./SetScanBar.svelte";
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
    /** The camera's inside the room on show's scan (bound: the stage says). */
    inside?: boolean;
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
    inside = $bindable(false),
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
  /** The house is being turned by hand. */
  let turning = $state(false);
  /** The room on show has a splat scan. */
  let scan = $state(false);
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

  /** The names are out: the house is at rest, or being turned by hand (they stay and their lines follow). */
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
    spots = layoutRails(seen, { w: open, h: height }, open / 2, railWidth, !!focus);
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

  const at = (e: PointerEvent) => {
    const r = canvas!.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top] as const;
  };

  function down(e: PointerEvent) {
    if (e.button !== 0 || !stage) return;
    pressed = true;
    turned = false;
    stage.down(...at(e));
  }

  function move(e: PointerEvent) {
    if (!stage) return;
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
    // Inside a scan, all round is the room.
    else if (focus && !inside) onclear();
  }

  const label = "Your home. Tap a room to look inside; drag to turn it.";
  /** Escape steps out of a scan first. */
  function stepOut(e: KeyboardEvent) {
    if (e.key === "Escape" && inside) (e.stopPropagation(), stage?.setInside(false));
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

<svelte:window onkeydowncapture={stepOut} />

<div class="house3d" bind:this={host} bind:clientWidth={width} bind:clientHeight={height}>
  <canvas
    bind:this={canvas}
    class:pointing={!!hot || !!overPiece}
    aria-label={inside ? "Inside the room, as scanned. Drag to look around." : focus ? "The room as a set. Drag to see it from another side." : label}
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={() => {
      pressed = false;
      stage?.up();
    }}
    onpointerleave={() => {
      if (!pressed) hot = overPiece = null;
    }}
    ondblclick={() => {
      if (!focus && !turned) app.resetOrbit();
    }}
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
    {@const has = withModels.has(chip.id)}
    <button
      class="model-chip"
      style:left="{chip.x}px"
      style:top="{chip.y}px"
      onpointerenter={() => nameOver(chip.id)}
      onpointerleave={() => nameOver(null)}
      onclick={() => {
        const id = chip.id;
        // The chip goes with the panel, before the pointer can leave it.
        clearTimeout(linger);
        lingering = null;
        onmodel(id);
      }}
      title={has ? `See or replace ${nameOf(chip.id) || roomName(chip.id)}'s scan` : `Add a 3D scan of ${nameOf(chip.id) || roomName(chip.id)}`}
      ><Icon name={has ? "scan" : "plus"} size={12} stroke={2} />Scan</button
    >
  {/if}

  <HouseDropTag {stage} {canvas} {level} {current} {focus} bind:dragging bind:target {ondropmodel} {ondragpanel} />

  {#if focus && (scan || both) && !aside}
    <SetScanBar {stage} room={focus} {both} {scan} {inside} {scans} />
  {/if}

  {#if !focus && app.orbited}
    <button class="reset" title="Back to the usual view" aria-label="Back to the usual view" onclick={() => app.resetOrbit()}>
      <svg aria-hidden="true" viewBox="0 0 16 16"><path d="M3 8a5 5 0 1 0 1.6-3.7M3 2.5v2.8h2.8" /></svg>
    </button>
  {/if}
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

  .leaders {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
  }

  /* "+ Scan" over a piece in the set. */
  .model-chip {
    position: absolute;
    z-index: 2;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 24px;
    padding: 0 9px 0 7px;
    border: 0;
    border-radius: var(--radius-s);
    background: var(--accent);
    color: var(--accent-ink);
    font-family: var(--mono);
    font-size: 11px;
    font-weight: 600;
    letter-spacing: var(--caps);
    text-transform: uppercase;
    transform: translate(-50%, calc(-100% - 10px));
    box-shadow: 0 4px 14px var(--shadow);
    animation: chip-in 0.18s ease-out;
  }

  .model-chip:hover {
    background: var(--accent-hover);
  }

  @keyframes chip-in {
    from {
      opacity: 0;
      transform: translate(-50%, calc(-100% - 4px));
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .model-chip {
      animation: none;
    }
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
    width: 16px;
    height: 16px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.6;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
</style>
