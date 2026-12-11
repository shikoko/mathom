<script lang="ts" module>
  import type { ShapeKind } from "../shape";

  /** The shapes a room can start from, in words and as a little outline on a 16-unit square. */
  export const SHAPE_WORDS: Record<ShapeKind, { name: string; a: string; icon: string }> = {
    rect: { name: "Rectangle", a: "a rectangle", icon: "2,4 14,4 14,12 2,12" },
    l: { name: "L shape", a: "an L", icon: "2,3 8,3 8,8 14,8 14,13 2,13" },
    t: { name: "T shape", a: "a T", icon: "2,3 14,3 14,8 10,8 10,13 6,13 6,8 2,8" },
    u: { name: "U shape", a: "a U", icon: "2,3 6,3 6,8 10,8 10,3 14,3 14,13 2,13" },
    s: { name: "S shape", a: "an S", icon: "6,3 14,3 14,8 10,8 10,13 2,13 2,8 6,8" },
    plus: { name: "Cross", a: "a cross", icon: "6,2 10,2 10,6 14,6 14,10 10,10 10,14 6,14 6,10 2,10 2,6 6,6" },
  };
</script>

<script lang="ts">
  // The plan editor's tools, in a rail down the plan's right edge like a
  // drawing app's: each with its key, and what it does beside it on hover.
  // They work on the room or zone that's picked; with none, they wait.
  import { SHAPES } from "../shape";
  import "./strip.css";

  interface Props {
    /** The room or zone picked, if any. */
    name: string | null;
    /** The room a new zone goes in: the one picked, or the picked zone's. */
    zoneRoom: string | null;
    /** Which of the shapes it is now, if one. */
    shape: ShapeKind | null;
    freeCorners: boolean;
    straightening: boolean;
    painting: boolean;
    erasing: boolean;
    onshape: (kind: ShapeKind) => void;
    oncorners: () => void;
    onstraighten: () => void;
    onbrush: (erase: boolean) => void;
    onzone: () => void;
  }

  let { name, zoneRoom, shape, freeCorners, straightening, painting, erasing, onshape, oncorners, onstraighten, onbrush, onzone }: Props =
    $props();

  let shapes = $state(false);
  let rail = $state<HTMLElement>();
  $effect(() => {
    if (!name) shapes = false;
  });

  /** Opens the shapes to pick one from (R), with the keyboard on the first. */
  export function openShapes() {
    if (!name) return;
    shapes = true;
    queueMicrotask(() => rail?.querySelector<HTMLElement>(".shapes .tool")?.focus());
  }

  /** Escape closes the shapes, if they're open. */
  export function stepBack(): boolean {
    if (!shapes) return false;
    shapes = false;
    return true;
  }

  const ICONS = {
    shape: "M3 6h8v5h10v8H3z",
    corners: "M6 18V6h12",
    straighten: "M5 4v15h15M5 13h6v6",
    grow: "M4 4h16v16H4zM12 8v8M8 12h8",
    trim: "M4 4h16v16H4zM8 12h8",
    zone: "M4 4h16v16H4zM4 12h9V4",
  };
  const tools = $derived([
    { id: "shape", key: "R", tip: "Start from a shape", on: shapes, off: !name, act: () => (shapes ? (shapes = false) : openShapes()) },
    { id: "corners", key: "A", tip: "Free corners, at any angle", on: freeCorners, act: oncorners },
    { id: "straighten", key: "S", tip: "Straighten walls", on: straightening, off: !name, act: onstraighten },
    { id: "grow", key: "F", tip: "Grow, square by square", on: painting && !erasing, off: !name, act: () => onbrush(false), split: true },
    { id: "trim", key: "X", tip: "Trim, square by square", on: painting && erasing, off: !name, act: () => onbrush(true) },
    { id: "zone", key: "Z", tip: zoneRoom ? `Add a zone to ${zoneRoom}` : "Add a zone", off: !zoneRoom, act: onzone, split: true },
  ] as { id: keyof typeof ICONS; key: string; tip: string; on?: boolean; off?: boolean; act: () => void; split?: boolean }[]);
</script>

<div class="rail" bind:this={rail} role="toolbar" aria-orientation="vertical" aria-label="Plan tools">
  {#each tools as tool (tool.id)}
    {#if tool.split}<span class="split" aria-hidden="true"></span>{/if}
    <button
      class="tool"
      class:on={tool.on}
      class:trim={tool.id === "trim"}
      aria-pressed={tool.id === "shape" || tool.id === "zone" ? undefined : !!tool.on}
      aria-expanded={tool.id === "shape" ? shapes : undefined}
      aria-label={tool.tip}
      aria-keyshortcuts={tool.key}
      aria-disabled={tool.off}
      onclick={() => !tool.off && tool.act()}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[tool.id]} /></svg>
      <span class="key mono" aria-hidden="true">{tool.key}</span>
      <span class="tip" aria-hidden="true">{tool.off ? `${tool.tip}: pick a room first` : tool.tip}<kbd class="mono">{tool.key}</kbd></span>
    </button>
    {#if tool.id === "shape" && shapes && name}
      <div class="shapes" role="group" aria-label="Shapes for {name}">
        {#each SHAPES as kind (kind)}
          <button
            class="tool"
            class:on={shape === kind}
            aria-pressed={shape === kind}
            aria-label="Make {name} {SHAPE_WORDS[kind].a}"
            title={SHAPE_WORDS[kind].name}
            onclick={() => ((shapes = false), onshape(kind))}
          >
            <svg class="fill" viewBox="0 0 16 16" aria-hidden="true"><polygon points={SHAPE_WORDS[kind].icon} /></svg>
          </button>
        {/each}
      </div>
    {/if}
  {/each}
</div>

<style>
  .rail {
    position: absolute;
    z-index: 3;
    top: 50%;
    right: 12px;
    translate: 0 -50%;
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 6px;
    border-radius: var(--radius-l);
    background: var(--surface-2);
  }

  .tool {
    position: relative;
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    padding: 0;
    border: 0;
    border-radius: var(--radius);
    background: transparent;
    color: var(--muted);
  }

  .tool:hover:not([aria-disabled="true"]),
  .tool.on {
    background: var(--surface-3);
    color: var(--text-strong);
  }

  .tool.on {
    color: var(--accent);
  }

  /* Red, like the brush that takes floor away. */
  .tool.on.trim {
    color: var(--danger);
  }

  .tool[aria-disabled="true"] {
    color: var(--faint);
    opacity: 0.5;
    cursor: default;
  }

  .tool svg {
    width: 18px;
    height: 18px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .tool svg.fill {
    width: 16px;
    height: 16px;
    fill: currentColor;
    stroke: none;
  }

  .key {
    position: absolute;
    right: 3px;
    bottom: 2px;
    font-size: 9px;
    line-height: 1;
    color: var(--faint);
  }

  .split {
    height: 1px;
    margin: 2px 6px;
    background: var(--surface-3);
  }

  /* What a tool does, beside it on the plan's side. */
  .tip {
    position: absolute;
    right: calc(100% + 14px);
    top: 50%;
    translate: 0 -50%;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 6px 6px 10px;
    border-radius: var(--radius);
    background: var(--surface-4);
    color: var(--text-strong);
    font-size: 13px;
    white-space: nowrap;
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.12s ease;
  }

  .tool:hover .tip,
  .tool:focus-visible .tip {
    opacity: 1;
    transition-delay: 0.25s;
  }

  .tip kbd {
    padding: 1px 5px;
    border-radius: var(--radius-s);
    background: var(--surface-5);
    color: var(--muted);
    font-size: 11px;
  }

  /* The shapes open out beside the rail, in a column of their own. */
  .shapes {
    position: absolute;
    top: 6px;
    right: calc(100% + 8px);
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 6px;
    border-radius: var(--radius-l);
    background: var(--surface-2);
    animation: plan-strip-in 0.15s ease-out;
  }
</style>
