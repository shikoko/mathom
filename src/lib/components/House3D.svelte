<!-- Home's house in 3D. From afar it's the plan, flat, with the rooms' names
     out on the rails like the SVG house; tap a room and it opens up as a set,
     seen from the front with the wall on your side gone (house3d/stage.ts).
     three.js is loaded with it, only when Home shows the house. -->
<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { cubicInOut } from "svelte/easing";
  import { Tween } from "svelte/motion";
  import { api } from "../api";
  import { app } from "../app.svelte";
  import { layoutRails, railLine, type RailSpot } from "../callouts";
  import type { Anchor3D, HouseStage, Level3D, Overlay3D, Preview3D, RoomPreview3D, Theme } from "../house3d/stage";
  import { isModelFile } from "../scan/files";
  import type { ScanTarget } from "../scan/scans.svelte";
  import Icon from "./Icon.svelte";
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
    /** The piece picked in the set, which offers to take a scan. */
    selected?: string | null;
    onselect?: (id: string | null) => void;
    /** Pieces that have a scan. */
    scanned?: Set<string>;
    /** "+ Scan" on a piece. */
    onscan?: (id: string) => void;
    /** A scan shown before it's kept. */
    preview?: Preview3D | null;
    /** A room's scan shown before it's kept. */
    roomPreview?: RoomPreview3D | null;
    /** Lines and boxes over a room's scan. */
    overlay?: Overlay3D | null;
    /** Room kept clear on the right, for a panel over the house. */
    aside?: number;
    /** A scan file dropped on the house: on a piece, its floor, a room, or the panel. */
    ondropscan?: (paths: string[], target: ScanTarget | { kind: "panel" } | null) => void;
    /** A scan file is over the panel. */
    ondragpanel?: (over: boolean) => void;
    /** A piece's scan couldn't be loaded. */
    onscanfail?: (id: string) => void;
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
    scanned = new Set(),
    onscan,
    preview = null,
    roomPreview = null,
    overlay = null,
    aside = 0,
    ondropscan,
    ondragpanel,
    onscanfail,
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
  let hot = $state<string | null>(null);
  let hotPart = $state<string | null>(null);
  /** The piece under the pointer in the set. */
  let overPiece = $state<string | null>(null);
  let pressed = false;
  let turned = false;
  let readTheme: ((host: HTMLElement) => Theme) | null = null;

  const level = $derived(levels.find((l) => l.id === current) ?? levels[0]);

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
        };
        made.onscanfail = (id) => onscanfail?.(id);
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
    if (piece) return onselect?.(piece === selected ? null : piece);
    const id = stage.pick(...at(e));
    if (id && id === focus) return onselect?.(null);
    if (id) onpick(id);
    else if (focus) onclear();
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

  // Scan files dragged over the house: what they'd land on.
  let dragging = $state(false);
  let dropAt = $state<{ x: number; y: number } | null>(null);
  let target = $state.raw<ScanTarget | { kind: "panel" } | null>(null);
  const dropOn = $derived(dragging && target?.kind === "piece" ? target.id : null);
  const dropRoom = $derived(dragging && target?.kind === "room" ? target.room : null);

  function targetAt(p: { x: number; y: number }): ScanTarget | { kind: "panel" } | null {
    if (!stage || !canvas) return null;
    if (document.elementFromPoint(p.x, p.y)?.closest("[data-scan-drop]")) return { kind: "panel" };
    const r = canvas.getBoundingClientRect();
    const [x, y] = [p.x - r.left, p.y - r.top];
    if (x < 0 || y < 0 || x > r.width || y > r.height) return null;
    const piece = focus ? stage.pickPiece(x, y) : null;
    if (piece) return { kind: "piece", id: piece };
    const floor = stage.floorAt(x, y);
    // Off the rooms, from afar: a new room.
    if (!floor) return focus ? null : { kind: "new-room", level: current };
    return focus ? { kind: "floor", room: floor.room, at: floor.at } : { kind: "room", room: floor.room };
  }

  function dragTo(p: { x: number; y: number }) {
    target = targetAt(p);
    const r = canvas?.getBoundingClientRect();
    dropAt = r ? { x: p.x - r.left, y: p.y - r.top } : null;
    ondragpanel?.(target?.kind === "panel");
  }

  onMount(() =>
    api.onFileDrop({
      over: (paths, p) => {
        // In the app the files are known as they come; in a browser only once dropped.
        if (paths.length && !paths.some(isModelFile)) return;
        dragging = true;
        dragTo(p);
      },
      move: (p) => dragging && dragTo(p),
      leave: () => {
        dragging = false;
        target = null;
        ondragpanel?.(false);
      },
      drop: (paths, p) => {
        if (!dragging) return;
        dragging = false;
        ondragpanel?.(false);
        const files = paths.filter(isModelFile);
        const on = targetAt(p);
        target = null;
        if (files.length) ondropscan?.(files, on);
      },
    }),
  );

  const nameOf = (id: string) => level?.pins.find((p) => p.id === id)?.name ?? "";
  const roomName = (id: string) => level?.rooms.find((r) => r.id === id)?.name ?? "";
  const dropLabel = $derived(
    !target
      ? "Drop it on a room"
      : target.kind === "piece"
        ? `Scan of ${nameOf(target.id)}`
        : target.kind === "floor"
          ? "A new piece here"
          : target.kind === "room"
            ? `Into ${roomName(target.room)}`
            : target.kind === "new-room"
              ? "A new room"
              : "",
  );
</script>

{#snippet mark(kind: Call["kind"])}
  <span class="code" aria-hidden="true">
    <svg class="mark" viewBox="0 0 10 10">
      {#if kind === "zone"}<path d="M5 1l4 4-4 4-4-4z" />{:else}<rect x="1.5" y="1.5" width="7" height="7" />{/if}
    </svg>
  </span>
{/snippet}

<div class="house3d" bind:this={host} bind:clientWidth={width} bind:clientHeight={height}>
  <canvas
    bind:this={canvas}
    class:pointing={!!hot || !!overPiece}
    aria-label={focus ? "The room as a set. Drag to see it from another side." : "Your home. Tap a room to look inside; drag to turn it."}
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
          >{@render mark(c.kind)}<span class="label">{c.name}</span></span
        >
      {/if}
    {/each}
  {/if}

  {#if chip && onscan}
    {@const has = scanned.has(chip.id)}
    <button
      class="scan-chip"
      style:left="{chip.x}px"
      style:top="{chip.y}px"
      onpointerenter={() => nameOver(chip.id)}
      onpointerleave={() => nameOver(null)}
      onclick={() => {
        const id = chip.id;
        // The chip goes with the panel, before the pointer can leave it.
        clearTimeout(linger);
        lingering = null;
        onscan(id);
      }}
      title={has ? `See or replace ${nameOf(chip.id) || roomName(chip.id)}'s scan` : `Add a 3D scan of ${nameOf(chip.id) || roomName(chip.id)}`}
      ><Icon name={has ? "scan" : "plus"} size={12} stroke={2} />Scan</button
    >
  {/if}

  {#if dragging && dropAt && target?.kind !== "panel"}
    <span class="drop-tag mono" class:none={!target} style:left="{dropAt.x}px" style:top="{dropAt.y}px">{dropLabel}</span>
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
    overflow: visible;
    pointer-events: none;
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

  .leader circle,
  .leader .ring {
    opacity: 0;
    transition:
      opacity 0.15s ease,
      stroke 0.2s ease;
  }

  .leader circle {
    fill: var(--faint);
  }

  .leader .ring {
    fill: none;
    stroke: var(--text-2);
    stroke-width: 1.2;
  }

  .leader.shown polyline {
    stroke-dashoffset: 0;
    opacity: 1;
    transition:
      stroke 0.2s ease,
      stroke-dashoffset 0.35s cubic-bezier(0.3, 0.7, 0.3, 1) calc(var(--turn, 0) * 90ms);
    animation: draw-out 0.5s cubic-bezier(0.3, 0.7, 0.3, 1) calc(var(--turn, 0) * 90ms) backwards;
  }

  .leader.shown circle,
  .leader.shown .ring {
    opacity: 1;
    transition-delay: calc(0.25s + var(--turn, 0) * 90ms);
  }

  @keyframes draw-out {
    from {
      stroke-dashoffset: 1;
    }
  }

  .leader.hot polyline {
    stroke: var(--text-2);
  }

  .leader.hot .ring {
    stroke: var(--text-strong);
  }

  .leader.lit polyline {
    stroke: var(--accent);
  }

  .leader.lit circle {
    fill: var(--accent);
  }

  .leader.lit .ring {
    fill: none;
    stroke: var(--accent);
  }

  /* As on the SVG house: the name sits on a row as tall as the leader's end
     is high above it, so the line meets its middle. */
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
    text-decoration: none;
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

  .callout .code {
    color: var(--faint);
    font-size: 10px;
  }

  /* A zone's diamond or a piece's square, as on its mark on the house. */
  .callout .mark {
    display: block;
    width: 9px;
    height: 9px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.3;
  }

  .callout.hot .code {
    color: var(--text-2);
  }

  .callout .label {
    justify-self: start;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  button.callout:hover,
  a.callout:hover,
  .callout.hot,
  .callout:focus-visible {
    color: var(--text-strong);
    outline: none;
  }

  /* The room on show is a tag in the accent, like a lit room's floor. */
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

  /* "+ Scan" over a piece in the set. */
  .scan-chip {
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
    letter-spacing: 0.06em;
    text-transform: uppercase;
    transform: translate(-50%, calc(-100% - 10px));
    box-shadow: 0 4px 14px var(--shadow);
    animation: chip-in 0.18s ease-out;
  }

  .scan-chip:hover {
    background: var(--accent-hover);
  }

  @keyframes chip-in {
    from {
      opacity: 0;
      transform: translate(-50%, calc(-100% - 4px));
    }
  }

  /* What a scan file being dragged would land on. */
  .drop-tag {
    position: absolute;
    z-index: 2;
    padding: 3px 8px;
    border-radius: var(--radius-s);
    background: var(--accent);
    color: var(--accent-ink);
    font-size: 11px;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    white-space: nowrap;
    pointer-events: none;
    transform: translate(14px, 14px);
  }

  .drop-tag.none {
    background: var(--surface-3);
    color: var(--muted);
  }

  @media (prefers-reduced-motion: reduce) {
    .scan-chip {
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
