<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";
  import { listen } from "@tauri-apps/api/event";
  import { getCurrentWindow } from "@tauri-apps/api/window";

  const win = getCurrentWindow();

  let maximised = $state(false);
  // The pointer is over the maximise button. A native stand-in sits on top of
  // it for Snap Layouts, so the button never sees the pointer itself.
  let hovered = $state(false);
  let maximise: HTMLButtonElement;

  $effect(() => {
    const sync = async () => {
      maximised = await win.isMaximized();
    };
    void sync();

    // Keep the stand-in over the button whenever the layout moves.
    let placed = "";
    const place = () => {
      const box = maximise.getBoundingClientRect();
      const area = {
        right: window.innerWidth - box.right,
        top: box.top,
        width: box.width,
        height: box.height,
      };
      const key = JSON.stringify(area);
      if (key === placed) return;
      placed = key;
      invoke("place_maximise", { area }).catch(() => {});
    };
    const observer = new ResizeObserver(place);
    observer.observe(document.documentElement);
    observer.observe(maximise);
    place();

    const stops = [
      win.onResized(sync),
      listen<boolean>("maximise-hover", (event) => (hovered = event.payload)),
      listen("maximise-click", () => win.toggleMaximize()),
    ];
    return () => {
      observer.disconnect();
      for (const stop of stops) void stop.then((unlisten) => unlisten());
      invoke("place_maximise", { area: null }).catch(() => {});
    };
  });
</script>

<div class="controls">
  <button aria-label="Minimise" title="Minimise" onclick={() => win.minimize()}>
    <svg aria-hidden="true" viewBox="0 0 10 10"><path d="M0 5.5h10" /></svg>
  </button>
  <button
    bind:this={maximise}
    class:hovered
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

  button:hover,
  button.hovered {
    background: var(--surface-2);
    color: var(--text);
  }

  button:active {
    background: var(--surface-3);
  }

  /* Closing the window quits MATHOM, so its button is pastel red all the
     time, not just under the pointer: it can't pass for the close button of
     a screen. */
  .close {
    background: color-mix(in srgb, var(--quit) 14%, transparent);
    color: var(--quit);
  }

  .close:hover {
    background: var(--quit);
    color: var(--quit-ink);
  }

  .close:active {
    background: color-mix(in srgb, var(--quit) 82%, black);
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
