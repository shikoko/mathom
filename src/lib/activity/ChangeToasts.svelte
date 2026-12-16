<script lang="ts">
  // A change an AI app just made, for a moment, with Undo. More than three
  // at once and the rest wait in Activity.
  import { fly } from "svelte/transition";
  import Icon from "../components/Icon.svelte";
  import { paths } from "../router.svelte";
  import { detail, headline } from "./model";
  import { activity } from "./state.svelte";

  const SHOWN = 3;
  const shown = $derived(activity.toasts.slice(-SHOWN));
  const more = $derived(activity.toasts.length - shown.length);
</script>

<div class="toasts" role="status" aria-live="polite">
  {#if more > 0}
    <a class="more" href={paths.activity()} onclick={() => activity.dismissAll()}>
      {more} more change{more === 1 ? "" : "s"} in Activity
    </a>
  {/if}
  {#each shown as change (change.id)}
    <div
      class="toast"
      role="group"
      aria-label={headline(change)}
      in:fly={{ x: 24, duration: 240 }}
      out:fly={{ x: 24, duration: 200 }}
      onpointerenter={() => activity.hold(change.id, true)}
      onpointerleave={() => activity.hold(change.id, false)}
    >
      <span class="app mono">{change.app.toUpperCase()}</span>
      <span class="text">
        <span class="line one-line">{headline(change)}</span>
        <span class="sub one-line">{detail(change)}</span>
      </span>
      <button class="btn undo" disabled={activity.busy.includes(change.id)} onclick={() => void activity.undo(change)}>
        <Icon name="turn" size={14} /> Undo
      </button>
      <button class="x" aria-label="Dismiss" onclick={() => activity.dismiss(change.id)}>
        <Icon name="close" size={14} />
      </button>
    </div>
  {/each}
</div>

<style>
  .toasts {
    position: fixed;
    right: 20px;
    bottom: 88px;
    z-index: 55;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 8px;
    width: 400px;
    max-width: calc(100vw - 40px);
    pointer-events: none;
  }

  .toast,
  .more {
    pointer-events: auto;
  }

  .toast {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    padding: 10px 10px 10px 12px;
    border-radius: var(--radius-l);
    background: var(--surface-4);
    box-shadow: 0 12px 32px color-mix(in srgb, var(--shadow) 50%, transparent);
  }

  .app {
    flex: none;
    max-width: 110px;
    overflow: hidden;
    padding: 3px 6px;
    border-radius: var(--radius-s);
    background: var(--accent-floor);
    color: var(--accent);
    font-size: 9.5px;
    letter-spacing: var(--caps);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .line {
    font-size: 14px;
    color: var(--text-strong);
  }

  .sub {
    font-size: 12px;
    color: var(--muted);
  }

  .undo {
    flex: none;
    gap: 6px;
    height: 30px;
    background: var(--surface-5);
  }

  .x {
    display: flex;
    padding: 4px;
    border: 0;
    border-radius: var(--radius-s);
    background: transparent;
    color: var(--muted);
  }

  .x:hover {
    background: var(--surface-5);
  }

  .more {
    padding: 6px 12px;
    border-radius: var(--radius);
    background: var(--surface-3);
    font-size: 12.5px;
    color: var(--text-2);
    text-decoration: none;
  }

  .more:hover {
    background: var(--surface-4);
  }
</style>
