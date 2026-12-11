<script lang="ts">
  // The place being dragged, under the pointer, saying where it would go.
  import { KIND_LABEL } from "../placeKinds";
  import type { PlaceDrag } from "../placeMover.svelte";
  import PlaceGlyph from "./PlaceGlyph.svelte";

  let { drag }: { drag: PlaceDrag } = $props();

  const where = $derived.by(() => {
    const { place, over, ok } = drag;
    if (!over) return null;
    if (!ok) return `${KIND_LABEL[place.kind]} can't go in a ${KIND_LABEL[over.kind].toLowerCase()}`;
    return over.id === place.parentId ? `Stays in ${over.name}` : `Into ${over.name}`;
  });
</script>

<div class="ghost" style:left="{drag.x - Math.min(drag.dx, 40)}px" style:top="{drag.y - drag.dy}px" aria-hidden="true">
  <span class="chip"><PlaceGlyph kind={drag.place.kind} />{drag.place.name}</span>
  {#if where}<span class="where mono" class:no={!drag.ok}>{where}</span>{/if}
</div>

<style>
  .ghost {
    position: fixed;
    z-index: 50;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
    pointer-events: none;
  }

  .chip {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 40px;
    padding: 0 14px 0 12px;
    border-radius: var(--radius);
    background: var(--surface-4);
    box-shadow: 0 12px 32px -8px var(--shadow);
    font-size: 14px;
    font-weight: 500;
    color: var(--text-strong);
    transform: rotate(-1.5deg);
  }

  .where {
    padding: 3px 7px;
    border-radius: var(--radius-s);
    background: var(--accent);
    color: var(--accent-ink);
    font-size: 10.5px;
    letter-spacing: var(--caps);
    text-transform: uppercase;
  }

  .where.no {
    background: var(--surface-5);
    color: var(--text-2);
  }
</style>
