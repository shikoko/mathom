<script lang="ts">
  // Picks a room's colour on the plan: none, one of the swatches, or a
  // colour of your own. It opens upwards, since it sits under the plan.
  import { CUSTOM_START, SWATCHES, colourName, isCustom, roomHue } from "../colours";

  interface Props {
    color: string | null;
    onchange: (color: string | null) => void;
  }

  let { color, onchange }: Props = $props();
  let open = $state(false);
  let root = $state<HTMLDivElement>();

  const custom = $derived(isCustom(color) ? color : null);

  function choose(next: string | null) {
    open = false;
    if (next !== color) onchange(next);
  }

  function outside(event: MouseEvent) {
    if (open && root && !root.contains(event.target as Node)) open = false;
  }

  function onkeydown(event: KeyboardEvent) {
    if (open && event.key === "Escape") {
      event.preventDefault();
      open = false;
    }
  }
</script>

<svelte:window onclick={outside} {onkeydown} />

<div class="room-colour" bind:this={root}>
  <button
    type="button"
    class="btn icon current"
    title="Colour: {colourName(color)}"
    aria-label="Room colour: {colourName(color)}"
    aria-expanded={open}
    onclick={() => (open = !open)}
  >
    <span class="chip" class:none={!color} style:--hue={roomHue(color)}></span>
  </button>

  {#if open}
    <div class="palette" role="menu" aria-label="Room colour">
      <button
        type="button"
        role="menuitemradio"
        aria-checked={!color}
        class="swatch none"
        title="No colour"
        aria-label="No colour"
        onclick={() => choose(null)}
      ></button>
      {#each SWATCHES as swatch (swatch.id)}
        <button
          type="button"
          role="menuitemradio"
          aria-checked={color === swatch.id}
          class="swatch"
          style:--hue={roomHue(swatch.id)}
          title={swatch.name}
          aria-label={swatch.name}
          onclick={() => choose(swatch.id)}
        ></button>
      {/each}
      <label
        class="swatch custom"
        class:set={!!custom}
        style:--hue={custom}
        title={custom ? `Custom ${custom}` : "Your own colour"}
      >
        <input
          type="color"
          value={custom ?? CUSTOM_START}
          aria-label="Your own colour"
          onchange={(e) => choose(e.currentTarget.value)}
        />
      </label>
    </div>
  {/if}
</div>

<style>
  .room-colour {
    position: relative;
  }

  .current {
    justify-content: center;
  }

  /* The room's colour as a little tile of the plan. */
  .chip {
    width: 16px;
    height: 16px;
    border-radius: var(--radius-s);
    background: var(--hue);
  }

  .chip.none {
    background: radial-gradient(circle, var(--tile-dot) 1.2px, transparent 1.6px) 0 0 / 5px 5px, var(--tile);
  }

  .palette {
    position: absolute;
    z-index: 10;
    bottom: calc(100% + 8px);
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    gap: 6px;
    padding: 8px;
    border-radius: var(--radius-l);
    background: var(--surface-3);
    box-shadow: 0 12px 32px color-mix(in srgb, var(--shadow) 50%, transparent);
  }

  .swatch {
    position: relative;
    width: 26px;
    height: 26px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-s);
    background: var(--hue);
    cursor: pointer;
  }

  .swatch:hover {
    filter: brightness(1.15);
  }

  /* The chosen one carries a dot. */
  .swatch[aria-checked="true"]::after,
  .swatch.custom.set::after {
    content: "";
    position: absolute;
    left: 50%;
    top: 50%;
    width: 6px;
    height: 6px;
    margin: -3px 0 0 -3px;
    border-radius: 50%;
    background: var(--bg);
  }

  .swatch.none {
    background: radial-gradient(circle, var(--tile-dot) 1.4px, transparent 1.8px) 0 0 / 6px 6px, var(--tile);
  }

  .swatch.none[aria-checked="true"]::after {
    background: var(--text-strong);
  }

  /* Your own colour: a rainbow until one is picked. */
  .swatch.custom {
    background: conic-gradient(
      from 90deg,
      var(--swatch-rose),
      var(--swatch-amber),
      var(--swatch-lime),
      var(--swatch-teal),
      var(--swatch-blue),
      var(--swatch-violet),
      var(--swatch-rose)
    );
  }

  .swatch.custom.set {
    background: var(--hue);
  }

  .swatch.custom input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
    cursor: pointer;
  }
</style>
