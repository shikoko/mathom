<script lang="ts">
  // Shown while photos are dragged over the window with the assistant on:
  // dropping them anywhere scans them.
  import Corners from "../components/Corners.svelte";
  import { inbox } from "./inbox.svelte";
</script>

{#if inbox.dragging !== null}
  <div class="overlay" aria-live="polite">
    <div class="frame">
      <Corners arm={22} />
      <span class="mono count"><span class="led"></span> {inbox.dragging} {inbox.dragging === 1 ? "FILE" : "FILES"}</span>
      <h2>Drop to scan</h2>
      <p>The assistant lists what's on each photo and where it goes. Nothing is added until you've checked it.</p>
    </div>
  </div>
{/if}

<style>
  .overlay {
    position: fixed;
    inset: 0;
    z-index: 50;
    display: flex;
    padding: 24px;
    background: color-mix(in srgb, var(--bg) 72%, transparent);
    backdrop-filter: blur(6px);
    pointer-events: none;
    animation: in 160ms ease-out both;
  }

  .frame {
    position: relative;
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    text-align: center;
  }

  .count {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 11px;
    letter-spacing: var(--caps);
    color: var(--accent);
  }

  .led {
    width: 6px;
    height: 6px;
    background: var(--accent);
    box-shadow: 0 0 8px var(--accent);
  }

  h2 {
    font-size: 34px;
    font-weight: 600;
    letter-spacing: -0.02em;
    color: var(--text-strong);
  }

  p {
    max-width: 420px;
    font-size: 14px;
    color: var(--muted);
  }

  @keyframes in {
    from {
      opacity: 0;
    }
  }
</style>
