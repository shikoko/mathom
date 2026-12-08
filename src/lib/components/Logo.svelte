<script lang="ts">
  // The name in 5×7 LED cells, unlit cells showing like a departures board,
  // then a two-by-two full stop in the accent that blinks like a text cursor.
  // This is the one place the dot-matrix look is used.
  const GLYPHS: Record<string, string> = {
    M: "10001110111010110101100011000110001",
    A: "01110100011000111111100011000110001",
    T: "11111001000010000100001000010000100",
    H: "10001100011000111111100011000110001",
    O: "01110100011000110001100011000101110",
  };

  let { text = "MATHOM", pitch = 3 }: { text?: string; pitch?: number } = $props();

  /** Each cell is a square one unit smaller than the pitch, so the gaps stay crisp. */
  const size = $derived(pitch - 1);

  const cells = $derived.by(() => {
    const out: { x: number; y: number; on: boolean }[] = [];
    [...text.toUpperCase()].forEach((letter, n) => {
      const glyph = GLYPHS[letter] ?? "0".repeat(35);
      for (let row = 0; row < 7; row++) {
        // Each letter is five columns plus one blank column after it.
        for (let col = 0; col < 6; col++) {
          const on = col < 5 && glyph[row * 5 + col] === "1";
          out.push({ x: (n * 6 + col) * pitch, y: row * pitch, on });
        }
      }
    });
    return out;
  });

  /** The full stop sits on the baseline, after the blank column. */
  const stop = $derived.by(() => {
    const left = text.length * 6;
    return [0, 1].flatMap((dx) => [5, 6].map((row) => ({ x: (left + dx) * pitch, y: row * pitch })));
  });

  const width = $derived((text.length * 6 + 2) * pitch - 1);
  const height = $derived(7 * pitch - 1);
</script>

<svg role="img" aria-label="Mathom" {width} {height} viewBox="0 0 {width} {height}">
  {#each cells as cell}
    <rect x={cell.x} y={cell.y} width={size} height={size} class:on={cell.on} />
  {/each}
  <g class="stop">
    {#each stop as cell}
      <rect x={cell.x} y={cell.y} width={size} height={size} />
    {/each}
  </g>
</svg>

<style>
  svg {
    display: block;
    flex: none;
  }

  rect {
    fill: var(--logo-off);
  }

  rect.on {
    fill: var(--text-strong);
  }

  .stop rect {
    fill: var(--accent);
  }

  /* On for half a second, off for half a second, like a text cursor. Turned
     off with reduced motion by the rule in app.css. */
  .stop {
    animation: blink 1.06s steps(1, end) infinite;
  }

  @keyframes blink {
    50% {
      opacity: 0;
    }
  }
</style>
