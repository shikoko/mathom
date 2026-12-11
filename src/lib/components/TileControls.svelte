<script lang="ts">
  // What a widget on Home has while arranging: a button that takes it off
  // the board (not the house's), and its corners, which resize it.
  import type { Corner } from "../widgets";
  import Icon from "./Icon.svelte";

  interface Props {
    /** The widget's name, for its remove button; null for one that stays. */
    name: string | null;
    /** The corner being dragged, if any. */
    active: Corner | null;
    onremove: () => void;
    ongrab: (event: PointerEvent, corner: Corner) => void;
  }

  let { name, active, onremove, ongrab }: Props = $props();

  const CORNERS: Corner[] = ["nw", "ne", "sw", "se"];
</script>

{#if name}
  <button class="remove" title="Remove {name}" aria-label="Remove {name}" onclick={onremove}
    ><Icon name="close" size={12} stroke={2.4} /></button
  >
{/if}
{#each CORNERS as corner (corner)}
  <i class="grip {corner}" class:active={active === corner} onpointerdown={(e) => ongrab(e, corner)} aria-hidden="true"></i>
{/each}

<style>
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

  :global(.tile:hover) .remove,
  :global(.tile:focus-within) .remove {
    opacity: 1;
  }

  :global(.tile.held) .remove {
    opacity: 0;
  }
</style>
