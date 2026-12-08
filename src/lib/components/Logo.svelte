<script lang="ts">
  // The name in 5×7 dot-matrix letters: the one place the dot-matrix look is used.
  const GLYPHS: Record<string, string> = {
    M: "10001110111010110101100011000110001",
    A: "01110100011000111111100011000110001",
    T: "11111001000010000100001000010000100",
    H: "10001100011000111111100011000110001",
    O: "01110100011000110001100011000101110",
  };

  let { text = "MATHOM", pitch = 3 }: { text?: string; pitch?: number } = $props();

  const dots = $derived.by(() => {
    const out: { x: number; y: number; on: boolean }[] = [];
    [...text.toUpperCase()].forEach((letter, n) => {
      const glyph = GLYPHS[letter] ?? "0".repeat(35);
      for (let row = 0; row < 7; row++) {
        // Each letter is five columns plus one blank column between letters.
        for (let col = 0; col < 6; col++) {
          if (col === 5 && n === text.length - 1) continue;
          const on = col < 5 && glyph[row * 5 + col] === "1";
          out.push({ x: (n * 6 + col) * pitch + pitch / 2, y: row * pitch + pitch / 2, on });
        }
      }
    });
    return out;
  });
  const width = $derived((text.length * 6 - 1) * pitch);
</script>

<svg
  role="img"
  aria-label="Mathom"
  width={width}
  height={7 * pitch}
  viewBox="0 0 {width} {7 * pitch}"
>
  {#each dots as dot}
    <circle cx={dot.x} cy={dot.y} r={pitch / 3} class:on={dot.on} />
  {/each}
</svg>

<style>
  svg {
    display: block;
    flex: none;
  }

  circle {
    fill: var(--logo-off);
  }

  circle.on {
    fill: var(--text-strong);
  }
</style>
