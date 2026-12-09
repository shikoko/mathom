<script lang="ts">
  // A padlock in square LED cells, like the wordmark. Its
  // shackle lifts when it opens; while asking, a sweep runs down it.
  let {
    cell = 6,
    open = false,
    asking = false,
    tone = "var(--accent)",
    off = "var(--logo-off)",
  }: { cell?: number; open?: boolean; asking?: boolean; tone?: string; off?: string } = $props();

  // 9 wide; the shackle is rows 0-4, the body 5-11.
  const SHACKLE = ["..XXXXX..", ".XX...XX.", ".X.....X.", ".X.....X.", ".X.....X."];
  const BODY = ["XXXXXXXXX", "XXXXXXXXX", "XXXX.XXXX", "XXXX.XXXX", "XXXX.XXXX", "XXXXXXXXX", "XXXXXXXXX"];
  const COLS = 11;
  const ROWS = 15;
  // The drawing sits one cell in from the left and three down, so the shackle has room to lift.
  const lit = (rows: string[], top: number) =>
    rows.flatMap((row, r) => [...row].flatMap((c, x) => (c === "X" ? [{ x: x + 1, y: r + top }] : [])));
  const shackle = lit(SHACKLE, 3);
  const body = lit(BODY, 8);
  const grid = Array.from({ length: COLS * ROWS }, (_, i) => ({ x: i % COLS, y: Math.floor(i / COLS) }));
  const size = $derived(cell - Math.max(1, Math.round(cell / 4)));
</script>

<svg
  class="lock"
  class:open
  class:asking
  width={COLS * cell}
  height={ROWS * cell}
  viewBox="0 0 {COLS * cell} {ROWS * cell}"
  style:--tone={tone}
  style:--off={off}
  style:--cell="{cell}px"
  aria-hidden="true"
>
  {#each grid as g}
    <rect class="off" x={g.x * cell} y={g.y * cell} width={size} height={size} />
  {/each}
  <g class="shackle">
    {#each shackle as c}
      <rect class="on" x={c.x * cell} y={c.y * cell} width={size} height={size} style:--r={c.y} />
    {/each}
  </g>
  {#each body as c}
    <rect class="on" x={c.x * cell} y={c.y * cell} width={size} height={size} style:--r={c.y} />
  {/each}
</svg>

<style>
  .lock {
    display: block;
    overflow: visible;
  }

  .off {
    fill: var(--off);
  }

  .on {
    fill: var(--tone);
  }

  .shackle {
    transform-box: view-box;
    transform-origin: calc(var(--cell) * 2.5) calc(var(--cell) * 8);
    transition: transform 420ms cubic-bezier(0.3, 1.6, 0.5, 1);
  }

  /* Open: the shackle lifts two cells. */
  .open .shackle {
    transform: translateY(calc(var(--cell) * -2));
  }

  .open .on {
    filter: drop-shadow(0 0 calc(var(--cell) * 0.8) var(--tone));
  }

  .asking .on {
    animation: sweep 1.1s steps(1) infinite;
    animation-delay: calc(var(--r) * 70ms);
  }

  @keyframes sweep {
    0% {
      opacity: 0.35;
    }
    12% {
      opacity: 1;
    }
    40% {
      opacity: 0.55;
    }
  }
</style>
