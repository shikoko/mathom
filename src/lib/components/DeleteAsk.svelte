<script lang="ts">
  // Asks before a place goes with the places and items in it: what goes,
  // that the items stay, and Keep or Delete. Escape or a click beside it
  // keeps the place.
  import { fade, scale } from "svelte/transition";
  import { deleting } from "../deleting.svelte";

  const asking = $derived(deleting.asking);

  /** Escape keeps it; no other screen hears it, so the plan editor stays open. */
  function onkeydown(event: KeyboardEvent) {
    if (!asking) return;
    if (event.key === "Escape" || event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.key === "Escape") asking.answer(false);
    }
  }

  const focus = (button: HTMLButtonElement) => button.focus();
</script>

<svelte:window onkeydowncapture={onkeydown} />

{#if asking}
  <div class="scrim" transition:fade={{ duration: 120 }} onclick={() => asking.answer(false)} aria-hidden="true"></div>
  <div class="ask" role="alertdialog" aria-labelledby="delete-ask" aria-describedby="delete-what" transition:scale={{ start: 0.96, duration: 140 }}>
    <h2 id="delete-ask">Delete {asking.place.name}?</h2>
    <p id="delete-what">{asking.what}</p>
    <div class="buttons">
      <button class="btn" onclick={() => asking.answer(false)}>Keep it</button>
      <button class="btn danger" {@attach focus} onclick={() => asking.answer(true)}>Delete</button>
    </div>
  </div>
{/if}

<style>
  .scrim {
    position: fixed;
    inset: 0;
    z-index: 60;
    background: color-mix(in srgb, var(--bg) 55%, transparent);
  }

  .ask {
    position: fixed;
    z-index: 61;
    left: 50%;
    top: 50%;
    translate: -50% -50%;
    width: min(420px, calc(100vw - 48px));
    padding: 20px 20px 16px;
    border-radius: var(--radius-l);
    background: var(--surface-4);
    box-shadow: 0 24px 64px color-mix(in srgb, var(--shadow) 55%, transparent);
  }

  h2 {
    margin: 0 0 8px;
    font-size: 16px;
    font-weight: 600;
  }

  p {
    margin: 0 0 16px;
    color: var(--muted);
    font-size: 14px;
    line-height: 1.5;
  }

  .buttons {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
</style>
