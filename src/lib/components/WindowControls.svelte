<script lang="ts">
  import { getCurrentWindow } from "@tauri-apps/api/window";

  const win = getCurrentWindow();

  let maximised = $state(false);

  $effect(() => {
    const sync = async () => {
      maximised = await win.isMaximized();
    };
    void sync();

    const stop = win.onResized(sync);
    return () => void stop.then((unlisten) => unlisten());
  });
</script>

<div class="controls">
  <button aria-label="Minimise" title="Minimise" onclick={() => win.minimize()}>
    <svg aria-hidden="true" viewBox="0 0 10 10"><path d="M0 5.5h10" /></svg>
  </button>
  <button
    aria-label={maximised ? "Restore" : "Maximise"}
    title={maximised ? "Restore" : "Maximise"}
    onclick={() => win.toggleMaximize()}
  >
    <svg aria-hidden="true" viewBox="0 0 10 10">
      {#if maximised}
        <rect x="0.5" y="2.5" width="7" height="7" rx="1.5" />
        <path d="M2.5 2.5v-.5A1.5 1.5 0 0 1 4 .5h4A1.5 1.5 0 0 1 9.5 2v4A1.5 1.5 0 0 1 8 7.5h-.5" />
      {:else}
        <rect x="0.5" y="0.5" width="9" height="9" rx="1.5" />
      {/if}
    </svg>
  </button>
  <button class="close" aria-label="Close" title="Close" onclick={() => win.close()}>
    <svg aria-hidden="true" viewBox="0 0 10 10"><path d="M.5.5l9 9m0-9-9 9" /></svg>
  </button>
</div>

<style>
  .controls {
    display: flex;
    gap: 2px;
    margin-left: 8px;
  }

  button {
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    padding: 0;
    border: 0;
    border-radius: var(--radius);
    background: none;
    color: var(--muted);
    cursor: default;
  }

  button:hover {
    background: var(--surface-2);
    color: var(--text);
  }

  button:active {
    background: var(--surface-3);
  }

  .close:hover {
    background: var(--danger);
    color: #fff;
  }

  svg {
    width: 10px;
    height: 10px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
</style>
