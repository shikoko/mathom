<script lang="ts">
  // How readable the theme is, as a row of lights: one for each pair that has
  // to stay easy to read, green when it is and yellow when it isn't, with a
  // Fix that changes as little as it can.
  import { maker } from "./maker.svelte";

  let open = $state(false);
  let root = $state<HTMLDivElement>();

  function outside(event: MouseEvent) {
    if (open && root && !root.contains(event.target as Node)) open = false;
  }
</script>

<svelte:window onclick={outside} />

<div class="readout" bind:this={root}>
  <button class="lights mono" aria-expanded={open} aria-label="How readable it is" onclick={() => (open = !open)}>
    {#each maker.checks as c (c.name)}
      <span class="led" class:low={c.ratio < c.need}></span>
    {/each}
    <span class="words">{maker.failing ? `${maker.failing} HARD TO READ` : "EASY TO READ"}</span>
  </button>
  {#if maker.failing}<button class="fix" onclick={() => maker.fix()}>Fix</button>{/if}

  {#if open}
    <div class="checks" role="status">
      {#each maker.checks as c (c.name)}
        <div class="row" class:low={c.ratio < c.need}>
          <span class="led"></span>
          <span class="name">{c.name}</span>
          <span class="ratio mono">{c.ratio.toFixed(1)}:1</span>
          <span class="need mono">{c.ratio < c.need ? `NEEDS ${c.need}` : "OK"}</span>
        </div>
      {/each}
    </div>
  {/if}
</div>

<style>
  .readout {
    position: relative;
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .lights {
    display: flex;
    align-items: center;
    gap: 5px;
    height: 28px;
    padding: 0 6px;
    border: 0;
    border-radius: var(--radius-s);
    background: none;
    font-size: 11px;
    letter-spacing: 0.06em;
    color: var(--muted);
  }

  .lights:hover,
  .lights[aria-expanded="true"] {
    background: var(--surface-2);
    color: var(--text);
  }

  .words {
    margin-left: 6px;
  }

  .led {
    width: 6px;
    height: 6px;
    background: var(--ok);
    box-shadow: 0 0 6px var(--ok);
  }

  .led.low,
  .low .led {
    background: var(--notice);
    box-shadow: 0 0 6px var(--notice);
  }

  .fix {
    height: 28px;
    padding: 0 12px;
    border: 0;
    border-radius: var(--radius-s);
    background: color-mix(in srgb, var(--notice) 16%, transparent);
    color: var(--notice);
    font-size: 12px;
    font-weight: 500;
  }

  .fix:hover {
    background: color-mix(in srgb, var(--notice) 26%, transparent);
  }

  /* Each pair, its contrast and what it needs, opened above the lights. */
  .checks {
    position: absolute;
    z-index: 5;
    right: 0;
    bottom: calc(100% + 8px);
    display: flex;
    flex-direction: column;
    gap: 2px;
    width: 320px;
    padding: 6px;
    border-radius: var(--radius);
    background: var(--surface-4);
    box-shadow: 0 12px 32px color-mix(in srgb, var(--shadow) 50%, transparent);
  }

  .row {
    display: grid;
    grid-template-columns: 6px 1fr auto 68px;
    align-items: center;
    gap: 12px;
    height: 28px;
    padding: 0 8px;
    font-size: 13px;
    color: var(--text-2);
  }

  .ratio {
    font-size: 12px;
    color: var(--text);
  }

  .need {
    font-size: 11px;
    letter-spacing: 0.06em;
    text-align: right;
    color: var(--faint);
  }

  .low .need {
    color: var(--notice);
  }
</style>
