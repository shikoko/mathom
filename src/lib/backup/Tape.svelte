<script lang="ts">
  // The last 60 days as an LED strip, one column a day, lit where a copy of
  // that day is kept. While a backup runs, today's column fills from the
  // bottom.
  import type { Copy } from "../api";

  let { copies, running = null }: { copies: Copy[]; running?: number | null } = $props();

  const DAYS = 60;
  const DOTS = 4;
  const DAY = 86_400_000;

  const days = $derived.by(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const kept = new Set(copies.map((c) => Math.floor((today.getTime() + DAY - new Date(c.made).getTime()) / DAY)));
    // Columns oldest first; 0 days back is today.
    return Array.from({ length: DAYS }, (_, n) => kept.has(DAYS - 1 - n));
  });
  const filled = $derived(running === null ? DOTS : Math.ceil(running * DOTS));
</script>

<div class="tape" role="img" aria-label="Copies kept over the last 60 days">
  {#each days as kept, n (n)}
    {@const today = n === DAYS - 1}
    <span class="day" class:kept={kept || (today && running !== null)} class:running={today && running !== null}>
      {#each Array(DOTS) as _, d (d)}
        <i class:lit={(kept || (today && running !== null)) && (!today || DOTS - d <= filled)}></i>
      {/each}
    </span>
  {/each}
</div>
<div class="scale mono" aria-hidden="true">
  <span style:left="0">60 DAYS AGO</span><span style:left="50%">30</span><span style:left="88.3%">7</span><span
    style:right="0">TODAY</span
  >
</div>

<style>
  .tape {
    display: grid;
    grid-template-columns: repeat(60, 1fr);
    gap: 3px;
  }

  .day {
    display: grid;
    gap: 3px;
  }

  i {
    display: block;
    aspect-ratio: 1;
    border-radius: 1px;
    background: var(--surface-2);
  }

  .kept i.lit {
    background: var(--accent);
    box-shadow: 0 0 6px color-mix(in srgb, var(--accent) 60%, transparent);
    opacity: 0.75;
  }

  .running i.lit {
    opacity: 1;
  }

  .running i:not(.lit) {
    background: var(--surface-4);
    animation: wait 0.6s steps(2) infinite;
  }

  @keyframes wait {
    50% {
      background: var(--accent-floor);
    }
  }

  .scale {
    position: relative;
    height: 12px;
    margin-top: 2px;
    font-size: 10px;
    letter-spacing: 0.08em;
    color: var(--muted);
  }

  .scale span {
    position: absolute;
    top: 0;
  }
</style>
