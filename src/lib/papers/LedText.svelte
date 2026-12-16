<script lang="ts">
  // An answer in 5×7 LED cells, lighting column by column like a departures
  // board turning over. The one dot-matrix element on the screen.
  import { LED_FONT } from "./led";

  let { text, cell = 7, gap = 2 }: { text: string; cell?: number; gap?: number } = $props();

  const chars = $derived([...text.toUpperCase()]);
  const cols = $derived(chars.length * 6 - 1);
  const lit = $derived(
    Array.from({ length: 7 * cols }, (_, i) => {
      const row = Math.floor(i / cols);
      const col = i % cols;
      const glyph = LED_FONT[chars[Math.floor(col / 6)] ?? " "] ?? LED_FONT[" "];
      const c = col % 6;
      return c < 5 && glyph[row * 5 + c] === "1";
    }),
  );

  // Light up a moment after showing, so the columns turn over in turn.
  let shown = $state(false);
  $effect(() => {
    void text;
    shown = false;
    const t = setTimeout(() => (shown = true), 60);
    return () => clearTimeout(t);
  });
</script>

<span
  class="led"
  role="img"
  aria-label={text}
  style:--cell="{cell}px"
  style:--gap="{gap}px"
  style:grid-template-columns="repeat({cols}, var(--cell))"
>
  {#each lit as on, i (i)}
    <i class:on={on && shown} style:transition-delay="{(i % cols) * 14}ms"></i>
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

  i.on {
    background: var(--accent);
    box-shadow: 0 0 calc(var(--cell) * 0.8) color-mix(in srgb, var(--accent) 35%, transparent);
  }
</style>
