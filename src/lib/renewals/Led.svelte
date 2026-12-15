<script lang="ts">
  // Figures in 5×7 LED cells, unlit cells showing like a departures board,
  // the way the logo draws the name. The one dot-matrix element on a screen.
  const FONT: Record<string, string> = {
    "0": "01110100011001110101110011000101110",
    "1": "00100011000010000100001000010001110",
    "2": "01110100010000100010001000100011111",
    "3": "11111000100010000010000011000101110",
    "4": "00010001100101010010111110001000010",
    "5": "11111100001111000001000011000101110",
    "6": "00110010001000011110100011000101110",
    "7": "11111000010001000100010000100001000",
    "8": "01110100011000101110100011000101110",
    "9": "01110100011000101111000010001001100",
    "-": "00000000000000011111000000000000000",
    " ": "00000000000000000000000000000000000",
  };

  let { text, cell = 6, gap = 2, tone = "accent" }: { text: string; cell?: number; gap?: number; tone?: "accent" | "danger" | "text" } =
    $props();

  const cols = $derived(text.length * 6 - 1);
  const lit = $derived(
    Array.from({ length: 7 * cols }, (_, i) => {
      const row = Math.floor(i / cols);
      const col = i % cols;
      const ch = text[Math.floor(col / 6)] ?? " ";
      const c = col % 6;
      return c < 5 && (FONT[ch] ?? FONT[" "])[row * 5 + c] === "1";
    }),
  );
</script>

<span
  class="led {tone}"
  role="img"
  aria-label={text.trim()}
  style:--cell="{cell}px"
  style:--gap="{gap}px"
  style:grid-template-columns="repeat({cols}, var(--cell))"
>
  {#each lit as on, i (i)}
    <i class:on style:transition-delay="{(i % cols) * 18}ms"></i>
  {/each}
</span>

<style>
  .led {
    display: grid;
    gap: var(--gap);
    flex: none;
  }

  i {
    width: var(--cell);
    height: var(--cell);
    border-radius: 1px;
    background: var(--logo-off);
    transition: background 90ms linear;
  }

  .accent i.on {
    background: var(--accent);
    box-shadow: 0 0 calc(var(--cell) * 0.8) color-mix(in srgb, var(--accent) 35%, transparent);
  }

  .danger i.on {
    background: var(--danger);
    box-shadow: 0 0 calc(var(--cell) * 0.8) color-mix(in srgb, var(--danger) 35%, transparent);
  }

  .text i.on {
    background: var(--text-strong);
  }
</style>
