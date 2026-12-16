<!-- What's over a piece picked in a set. In a room shown as scanned, the piece can be moved
     right where it is: drag it, turn it by the handle on the ring round it, or a quarter at a
     time; while it moves, how far it is from what's round it shows. A bar under it has Turn,
     Put back (where the scan has it) and Replace… (a model of the one there now, from the
     shop's page, a photo or a scan). Elsewhere, and for a room's name, "+ Scan" sits over its
     name as before. -->
<script lang="ts">
  import Icon from "../components/Icon.svelte";
  import ModelChip from "../components/ModelChip.svelte";
  import type { Anchor3D, HouseStage, Level3D } from "../house3d/stage";
  import { samePose, type Pose } from "../house3d/pieceBox";
  import { ringRadius } from "../house3d/pieceMarks";
  import { backToWall, caught } from "../house3d/piecePose";
  import { api } from "../api";
  import { pieces, toKept } from "./pieces.svelte";
  import ReplaceCard from "./ReplaceCard.svelte";
  import { replacer, type Fit } from "./replace.svelte";

  interface Props {
    stage: HouseStage;
    canvas: HTMLCanvasElement;
    level: Level3D | undefined;
    focus: string | null;
    selected: string | null;
    /** Where every name points, as of the last frame drawn: they follow it. */
    anchors: Map<string, Anchor3D>;
    /** What has a name in the set. */
    named: Set<string>;
    settled: boolean;
    inside: boolean;
    /** A panel is open over the house. */
    aside: boolean;
    withModels: Set<string>;
    onmodel?: (id: string) => void;
    onselect?: (id: string | null) => void;
  }

  let { stage, canvas, level, focus, selected, anchors, named, settled, inside, aside, withModels, onmodel, onselect }: Props = $props();

  const f = $derived(stage.furnish);
  const nameOf = (id: string) => level?.pins.find((p) => p.id === id)?.name ?? level?.rooms.find((r) => r.id === id)?.name ?? "";
  /** The piece picked can be moved: its room shows as scanned, and the scan has it. */
  const movable = $derived((void anchors, !!(focus && selected && !inside && f.prepare(selected))));
  const home = $derived(movable && selected ? f.homeOf(selected) : null);
  let carrying = $state<{ pin: string; dx: number; dy: number; from: Pose; x: number; y: number; moved: boolean } | null>(null);
  let turning = $state<{ pin: string; grab: number; from: Pose } | null>(null);
  const busy = $derived(!!carrying?.moved || !!turning);
  const pose = $derived((void anchors, movable && selected ? f.poseOf(selected) : null));
  const away = $derived(!!pose && !!home && !samePose(pose, home));
  const under = $derived((void anchors, movable && selected ? f.screenOf(selected) : null));
  const knob = $derived((void anchors, home && selected ? f.screenOf(selected, 0, ringRadius(home)) : null));
  const tags = $derived((void anchors, busy ? f.tags() : []));

  $effect(() => {
    f.ringFor = movable && !aside ? selected : null;
    stage.invalidate();
  });

  // "+ Scan" by a piece that can't be moved, or a room: the one picked, or one whose name is
  // pointed at (it stays a moment, to reach it).
  let lingering = $state<string | null>(null);
  let linger: ReturnType<typeof setTimeout> | undefined;
  export function nameOver(id: string | null) {
    clearTimeout(linger);
    if (id) lingering = id;
    else linger = setTimeout(() => (lingering = null), 1400);
  }
  const chipFor = $derived(focus && settled ? (lingering ?? (movable ? null : selected)) : null);
  const chip = $derived.by(() => {
    const a = chipFor ? anchors.get(chipFor) : undefined;
    return a?.seen && chipFor && named.has(chipFor) ? { id: chipFor, x: a.x, y: a.y } : null;
  });

  const at = (e: PointerEvent): [number, number] => {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };

  /** Keeps a piece where the hand left it, or lets it go back if it can't be kept. */
  async function keep(pin: string, now: Pose | null) {
    if (!now || !focus) return f.release(pin);
    const ok = await pieces.keep(pin, focus, now, f.unkept(pin), level?.zones ?? []);
    if (!ok) f.release(pin);
  }

  // The piece picked is carried by hand: the canvas hears it first, so the house doesn't turn.
  $effect(() => {
    const c = canvas;
    const down = (e: PointerEvent) => {
      if (!movable || !selected || e.button !== 0 || e.shiftKey || stage.pickPiece(...at(e)) !== selected) return;
      const hit = stage.planeAt(...at(e));
      const now = f.poseOf(selected);
      if (!hit || !now) return;
      e.stopPropagation();
      c.setPointerCapture(e.pointerId);
      carrying = { pin: selected, dx: now.x - hit.x, dy: now.y - hit.y, from: now, x: e.clientX, y: e.clientY, moved: false };
    };
    const move = (e: PointerEvent) => {
      const k = carrying;
      if (!k) return;
      e.stopPropagation();
      if (!k.moved && Math.hypot(e.clientX - k.x, e.clientY - k.y) < 4) return;
      k.moved = true;
      f.carrying = k.pin;
      const hit = stage.planeAt(...at(e));
      const now = f.poseOf(k.pin);
      if (hit && now) f.hold(k.pin, f.tryPose(k.pin, { x: hit.x + k.dx, y: hit.y + k.dy, angle: now.angle }));
    };
    const up = (e: PointerEvent) => {
      const k = carrying;
      if (!k) return;
      e.stopPropagation();
      carrying = null;
      f.carrying = null;
      stage.invalidate();
      // A tap on it, as ever, lets it go.
      if (!k.moved) return onselect?.(null);
      const now = f.poseOf(k.pin);
      if (now && !samePose(now, k.from)) void keep(k.pin, now);
    };
    c.addEventListener("pointerdown", down, { capture: true });
    c.addEventListener("pointermove", move, { capture: true });
    c.addEventListener("pointerup", up, { capture: true });
    c.addEventListener("pointercancel", up, { capture: true });
    return () => {
      c.removeEventListener("pointerdown", down, { capture: true });
      c.removeEventListener("pointermove", move, { capture: true });
      c.removeEventListener("pointerup", up, { capture: true });
      c.removeEventListener("pointercancel", up, { capture: true });
    };
  });

  // Turned by the handle on the ring: the way from the piece's middle to the hand.
  function angleAt(e: PointerEvent, pin: string): number | null {
    const now = f.poseOf(pin);
    const hit = stage.planeAt(...at(e));
    return now && hit ? Math.atan2(hit.y - now.y, hit.x - now.x) - Math.PI / 2 : null;
  }
  function turnDown(e: PointerEvent) {
    const now = selected ? f.poseOf(selected) : null;
    const a = selected ? angleAt(e, selected) : null;
    if (!selected || !now || a == null) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    turning = { pin: selected, grab: a - now.angle, from: now };
    f.carrying = selected;
  }
  function turnMove(e: PointerEvent) {
    const t = turning;
    const a = t ? angleAt(e, t.pin) : null;
    const now = t ? f.poseOf(t.pin) : null;
    if (t && a != null && now) f.hold(t.pin, f.tryPose(t.pin, { ...now, angle: caught(a - t.grab) }));
  }
  function turnUp() {
    const t = turning;
    if (!t) return;
    turning = null;
    f.carrying = null;
    const now = f.poseOf(t.pin);
    if (now && !samePose(now, t.from)) void keep(t.pin, now);
    stage.invalidate();
  }

  /** A quarter turn, where it stands (stepping in from a wall if it must). */
  function quarter() {
    const now = selected ? f.poseOf(selected) : null;
    if (!selected || !now) return;
    const to = f.tryPose(selected, { ...now, angle: now.angle + Math.PI / 2 });
    if (samePose(to, now)) return;
    f.hold(selected, to);
    void keep(selected, to);
  }

  // The card goes with the set.
  $effect(() => {
    if (!focus) replacer.close();
  });

  /** What a model made of the piece in the card should be like: the old one's size, its back to the wall it's nearest. */
  function fit(): Fit | null {
    const pin = replacer.now?.pin;
    const home = pin ? f.homeOf(pin) : null;
    const now = pin ? f.poseOf(pin) : null;
    const found = focus ? stage.find(focus) : null;
    if (!home || !now || !found) return null;
    return { box: { width: home.w, depth: home.d, height: home.h }, turn: backToWall(now, found.level.corners[found.index]), unkept: f.unkept(pin!) };
  }

  /** Scanned by itself instead: its box is kept first, so the scan stands in for it once it's kept. */
  function scanIt(id: string) {
    const box = f.unkept(id);
    if (box) void api.keepPieceBoxes([toKept(box)]).catch(() => {});
    replacer.close();
    onmodel?.(id);
  }

  /** Back where its room's scan has it. */
  async function putBack() {
    if (!selected || !home || !focus) return;
    const pin = selected;
    f.hold(pin, home);
    if (!(await pieces.putBack(pin, focus, home, level?.zones ?? []))) f.release(pin);
  }
</script>

{#each tags as t, i (i)}
  <span class="tag mono" style:left="{t.x}px" style:top="{t.y}px">{t.text}</span>
{/each}

{#if knob && selected && settled && !aside && (!carrying?.moved || turning)}
  <button
    class="knob"
    class:turning
    style:left="{knob.x}px"
    style:top="{knob.y}px"
    title="Drag to turn the {nameOf(selected)}"
    aria-label="Turn the {nameOf(selected)}"
    onpointerdown={turnDown}
    onpointermove={turnMove}
    onpointerup={turnUp}
    onpointercancel={turnUp}><Icon name="turn" size={13} stroke={2} /></button
  >
{/if}

{#if under && selected && settled && !aside && !busy}
  <div class="bar" style:left="{under.x}px" style:top="{under.y}px">
    <span class="hint mono"
      ><svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"
        ><path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3" /></svg
      >Drag to move</span
    >
    <button class="tool" onclick={quarter} title="Turn it a quarter"><Icon name="turn" size={14} />Turn</button>
    {#if away}
      <button class="tool" onclick={putBack} title="Back where the room's scan has it"><Icon name="history" size={14} />Put back</button>
    {/if}
    <button class="tool" onclick={() => replacer.open(selected!, nameOf(selected!), withModels.has(selected!))} title="With a 3D model of the one there now"
      ><Icon name="scan" size={14} />Replace…</button
    >
  </div>
{/if}

{#if replacer.now && focus && !aside}
  <ReplaceCard {fit} onscan={onmodel ? scanIt : undefined} />
{/if}

{#if chip && onmodel}
  <ModelChip
    x={chip.x}
    y={chip.y}
    name={nameOf(chip.id)}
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

<style>
  .tag {
    position: absolute;
    z-index: 3;
    padding: 2px 6px;
    border-radius: var(--radius-s);
    background: var(--accent);
    color: var(--accent-ink);
    font-size: 11px;
    font-weight: 600;
    transform: translate(-50%, -50%);
    pointer-events: none;
    white-space: nowrap;
  }

  .knob {
    position: absolute;
    z-index: 3;
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    border: 0;
    border-radius: 50%;
    background: var(--accent);
    color: var(--accent-ink);
    transform: translate(-50%, -50%);
    box-shadow: 0 2px 10px var(--shadow);
    cursor: grab;
    touch-action: none;
  }

  .knob.turning {
    cursor: grabbing;
  }

  .bar {
    position: absolute;
    z-index: 3;
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 4px;
    border-radius: var(--radius);
    background: var(--surface-2);
    box-shadow: 0 6px 22px var(--shadow);
    transform: translate(-50%, 26px);
    white-space: nowrap;
    animation: bar-in 0.18s ease-out;
  }

  @keyframes bar-in {
    from {
      opacity: 0;
      transform: translate(-50%, 20px);
    }
  }

  .hint {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 0 8px 0 6px;
    color: var(--muted);
    font-size: 11px;
    letter-spacing: var(--caps);
    text-transform: uppercase;
  }

  .hint svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .tool {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 28px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--radius-s);
    background: transparent;
    color: var(--text);
    font-size: 13px;
  }

  .tool:hover {
    background: var(--surface-3);
  }

  @media (prefers-reduced-motion: reduce) {
    .bar {
      animation: none;
    }
  }
</style>
