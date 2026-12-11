<script lang="ts">
  // Straighten's preview, across the top of the plan: how hard to go, what
  // that does to the room's corners, and Straighten or Cancel. The outline
  // it would get is shown on the plan (`preview`) until one of them.
  import type { Point } from "../api";
  import { shortcut } from "../platform";
  import { METRE } from "../house3d/set";
  import { FIRM, GENTLE, straighten } from "./straighten";
  import "./strip.css";

  interface Props {
    /** The room or zone, and its corners now. */
    name: string;
    corners: Point[];
    /** The outline straightening would give it, or null when it would change nothing. */
    preview?: Point[] | null;
    onapply: (corners: Point[]) => void;
    oncancel: () => void;
    /** The strip's height, which the plan keeps clear of. */
    height?: number;
  }

  let { name, corners, preview = $bindable(null), onapply, oncancel, height = $bindable(0) }: Props = $props();

  const HOW = { gentle: { name: "Gentle", how: GENTLE }, firm: { name: "Firm", how: FIRM } };
  /** Plan units in centimetres, to the nearest ten. */
  const cm = (units: number) => Math.round((units / METRE) * 10) * 10;
  let firm = $state(false);
  const chosen = $derived(HOW[firm ? "firm" : "gentle"]);
  const out = $derived(straighten(corners, chosen.how));
  const same = (a: Point[], b: Point[]) => a.length === b.length && a.every((p, i) => p.x === b[i].x && p.y === b[i].y);
  /** What straightening does to it, or why it can't. */
  const result = $derived.by(() => {
    if (!out) return { ok: false, says: `${chosen.name} would change ${name}'s floor too much.${firm ? " Try Gentle." : ""}` };
    if (same(out, corners)) return { ok: false, says: `${name}'s walls are as straight as ${chosen.name} makes them.` };
    return { ok: true, says: `Walls within ${chosen.how.angle}° of square are squared; steps under ${cm(chosen.how.jog)} cm go.` };
  });
  $effect(() => {
    preview = result.ok ? out : null;
    return () => (preview = null);
  });

  /** Straightens it as previewed. */
  export function apply() {
    if (result.ok && out) onapply(out);
  }
</script>

<div class="plan-strip straighten" role="region" aria-label="Straighten {name}" bind:offsetHeight={height}>
  <span class="what">Straighten {name}</span>
  <div class="switch" role="group" aria-label="How much">
    {#each [false, true] as hard (hard)}
      <button class:on={firm === hard} aria-pressed={firm === hard} onclick={() => (firm = hard)}>{HOW[hard ? "firm" : "gentle"].name}</button>
    {/each}
  </div>
  <p class="how">{result.says}</p>
  {#if result.ok && out}<span class="count mono">{corners.length} corners → <b>{out.length}</b></span>{/if}
  <div class="end">
    <button class="btn" onclick={oncancel} title="Cancel ({shortcut(['esc'])})">Cancel</button>
    <button class="btn primary" disabled={!result.ok} onclick={apply} title="Straighten {name} ({shortcut(['enter'])})">Straighten</button>
  </div>
</div>

<style>
  /* One row: what's straightened, how much, what that does, and the way out. */
  .straighten {
    display: flex;
    align-items: center;
    gap: 16px;
  }

  .what {
    font-size: 13px;
    color: var(--text-2);
    white-space: nowrap;
  }

  .how {
    flex: 1;
    padding-top: 0;
  }

  .count {
    font-size: 12px;
    color: var(--muted);
    white-space: nowrap;
  }

  .count b {
    font-weight: 500;
    color: var(--accent);
  }

  .end .btn.primary {
    height: 36px;
    background: var(--accent);
  }

  .end .btn.primary:hover:not(:disabled) {
    background: var(--accent-hover);
  }
</style>
