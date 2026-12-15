<script lang="ts">
  // Words that settle like a split-flap board: each letter turns through a
  // few others before it lands, left to right, a little after `delay`.
  import { untrack } from "svelte";
  import { reduced } from "../widgets/motion.svelte";

  let { text, delay = 0, tiles = false }: { text: string; delay?: number; tiles?: boolean } = $props();

  const SET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let shown = $state("");

  $effect(() => {
    const target = text;
    if (reduced) {
      shown = target;
      return;
    }
    const from = untrack(() => shown).padEnd(target.length, " ");
    let frame = 0;
    let timer: ReturnType<typeof setInterval> | undefined;
    const start = setTimeout(() => {
      timer = setInterval(() => {
        frame++;
        let out = "";
        let done = true;
        for (let i = 0; i < target.length; i++) {
          if (frame >= 3 + i * 1.2 || target[i] === " ") out += target[i];
          else {
            done = false;
            out += frame < 1 ? from[i] : SET[Math.floor(Math.random() * SET.length)];
          }
        }
        shown = out;
        if (done) clearInterval(timer);
      }, 45);
    }, delay);
    return () => {
      clearTimeout(start);
      clearInterval(timer);
    };
  });
</script>

<!-- Read out whole, as the word it settles on. -->
<span class="flap" class:tiles role="img" aria-label={text}>
  {#each [...shown.padEnd(text.length, " ")] as ch, i (i)}<i aria-hidden="true">{ch}</i>{/each}
</span>

<style>
  .flap {
    display: inline-flex;
    white-space: pre;
  }

  i {
    font-style: normal;
  }

  .tiles {
    gap: 1px;
  }

  .tiles i {
    display: inline-block;
    width: 1.05em;
    text-align: center;
    border-radius: 2px;
    background: var(--surface-3);
    line-height: 1.6;
    /* The fold across the middle of each flap. */
    background-image: linear-gradient(
      to bottom,
      transparent calc(50% - 0.5px),
      var(--bg) calc(50% - 0.5px) calc(50% + 0.5px),
      transparent calc(50% + 0.5px)
    );
  }
</style>
