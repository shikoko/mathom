<script lang="ts">
  // What's laid over the plan while editing it, above the names so they never
  // hide it: floor mode's brush, why it can't paint where it is, and the
  // outline a room would get if it were straightened.
  import type { Point, Rect } from "../api";
  import { BRUSH } from "./paint";

  interface Props {
    /** The plan's view box, and the matrix that turns plan points into it. */
    box: Rect;
    matrix: string;
    /** Plan units per pixel, for strokes that stay the same width on screen. */
    unit: number;
    /** The stage's height in pixels, to keep the brush's reason on it. */
    height: number;
    /** A plan point in pixels on the stage. */
    screen: (x: number, y: number) => { left: number; top: number };
    /** The brush under the pointer in floor mode, and whether it takes floor away. */
    brush?: { at: Point; erase: boolean } | null;
    /** Why the brush can't add or take floor where it is. */
    why?: string | null;
    /** An outline to show over a room, like the one Straighten would give it. */
    ghost?: Point[] | null;
  }

  let { box, matrix, unit, height, screen, brush = null, why = null, ghost = null }: Props = $props();
</script>

{#if brush || ghost}
  <svg class="layer" viewBox="{box.x} {box.y} {box.w} {box.h}" aria-hidden="true">
    {#if ghost}
      <!-- Dotted like the guides, over the room as it is now, with its corners marked. -->
      <g class="ghost" transform={matrix}>
        <polygon points={ghost.map((p) => `${p.x},${p.y}`).join(" ")} stroke-width={2.5 * unit} stroke-dasharray="0 {6 * unit}" />
        {#each ghost as p, i (i)}
          <circle cx={p.x} cy={p.y} r={3.5 * unit} />
        {/each}
      </g>
    {/if}
    {#if brush}
      <!-- The squares a press would add or take away. -->
      <g class="brush" class:erase={brush.erase} class:cant={!!why} transform={matrix}>
        <rect x={brush.at.x} y={brush.at.y} width={BRUSH} height={BRUSH} stroke-width={2 * unit} stroke-dasharray="0 {5 * unit}" />
      </g>
    {/if}
  </svg>
{/if}
{#if brush && why}
  <!-- Under the brush, or over it near the bottom. -->
  {@const below = screen(brush.at.x + BRUSH / 2, brush.at.y + BRUSH)}
  {@const above = screen(brush.at.x + BRUSH / 2, brush.at.y)}
  <span class="why" style:left="{below.left}px" style:top="{below.top + 40 > height ? above.top - 32 : below.top + 8}px">{why}</span>
{/if}

<style>
  .layer {
    position: absolute;
    inset: 0;
    z-index: 4;
    display: block;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
  .ghost polygon {
    fill: var(--accent);
    fill-opacity: 0.1;
    stroke: var(--accent);
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .ghost circle {
    fill: var(--accent);
  }
  /* The brush is dotted round, like the guides: the accent paints, red takes away. */
  .brush rect {
    fill: var(--accent);
    fill-opacity: 0.16;
    stroke: var(--accent);
    stroke-linecap: round;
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
  .why {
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
</style>
