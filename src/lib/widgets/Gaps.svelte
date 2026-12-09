<script lang="ts">
  // Fill the gaps: how many things have a photo, a receipt, a price and a
  // place, as meters that light up, and one next thing to do, typed out.
  import type { GapKind } from "../api";
  import { paths } from "../router.svelte";
  import Cursor from "./Cursor.svelte";
  import { reduced, ticker } from "./motion.svelte";
  import type { WidgetProps } from "./types";
  import Widget from "./Widget.svelte";

  let { stats, box }: WidgetProps = $props();

  const SEGMENTS = 20;
  const NAMES: Record<GapKind, string> = { photo: "Photo", receipt: "Receipt", price: "Price", place: "Place" };
  const TODO: Record<GapKind, (name: string) => string> = {
    photo: (name) => `Add a photo of ${name}`,
    receipt: (name) => `Add the receipt for ${name}`,
    price: (name) => `Add what ${name} cost`,
    place: (name) => `Give ${name} a place`,
  };

  const total = $derived(stats?.itemCount ?? 0);
  const gaps = $derived(stats?.gaps ?? []);
  const percent = $derived(
    total && gaps.length
      ? Math.floor((gaps.reduce((sum, g) => sum + total - g.missing, 0) / (total * gaps.length)) * 100)
      : 0,
  );

  /** One thing to do at a time, from each gap in turn. */
  const todo = $derived.by(() => {
    const out: { id: string; text: string }[] = [];
    for (let n = 0; n < 3; n++) {
      for (const g of gaps) {
        const item = g.some[n];
        if (item) out.push({ id: item.id, text: TODO[g.kind](item.name) });
      }
    }
    return out;
  });
  const tick = ticker(4600);
  const next = $derived(todo.length ? todo[tick.n % todo.length] : null);

  // Typed out a letter at a time.
  let typed = $state(0);
  $effect(() => {
    const text = next?.text ?? "";
    if (reduced) {
      typed = text.length;
      return;
    }
    typed = 0;
    const id = setInterval(() => {
      typed++;
      if (typed >= text.length) clearInterval(id);
    }, 28);
    return () => clearInterval(id);
  });

  const roomy = $derived(box.height > 200);
</script>

<Widget name="Fill the gaps">
  {#snippet meta()}{#if total}<b>{percent}%</b> done{/if}{/snippet}
  {#if total}
    <div class="meters" class:roomy>
      {#each gaps as g, row (g.kind)}
        {@const lit = Math.round(((total - g.missing) / total) * SEGMENTS)}
        <div class="meter">
          <span class="name">{NAMES[g.kind]}</span>
          <span class="segments" style:grid-template-columns="repeat({SEGMENTS}, 1fr)">
            {#each { length: SEGMENTS } as _, n (n)}
              <i class:on={n < lit} style:animation-delay="{row * 90 + n * 22}ms"></i>
            {/each}
          </span>
          <span class="mono left" class:done={g.missing === 0}>{g.missing === 0 ? "all" : `${g.missing} to go`}</span>
        </div>
      {/each}
    </div>
    {#if next}
      <a class="next" href={paths.edit(next.id)}>
        <span class="mono tag">Next</span>
        <span class="text">{next.text.slice(0, typed)}<Cursor size="12px" /></span>
      </a>
    {:else}
      <p class="none">Every thing has a photo, a receipt, a price and a place.</p>
    {/if}
  {:else}
    <p class="none">Once you add things, this shows what each one is missing.</p>
  {/if}
</Widget>

<style>
  .meters {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .meters.roomy {
    gap: 12px;
    margin-top: 4px;
  }

  .meter {
    display: grid;
    grid-template-columns: 58px 1fr 58px;
    align-items: center;
    gap: 12px;
    font-size: 13px;
    color: var(--text-2);
  }

  .segments {
    display: grid;
    gap: 2px;
    height: 8px;
  }

  .segments i {
    border-radius: 1px;
    background: var(--surface-3);
  }

  .segments i.on {
    background: var(--text-2);
    animation: light 240ms steps(1) both;
  }

  .left {
    font-size: 11px;
    color: var(--faint);
    text-align: right;
    white-space: nowrap;
  }

  .left.done {
    color: var(--ok);
  }

  .next {
    margin-top: auto;
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    min-height: 30px;
    padding: 0 10px;
    border-radius: var(--radius);
    background: var(--surface-3);
    font-size: 12px;
    color: var(--text);
  }

  .next:hover,
  .next:focus-visible {
    background: var(--surface-4);
  }

  .tag {
    flex: none;
    font-size: 10px;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--accent);
  }

  .text {
    display: flex;
    align-items: center;
    gap: 2px;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
  }

  .none {
    font-size: 13px;
    color: var(--faint);
  }

  .meters + .none {
    margin-top: auto;
    font-size: 12px;
  }

  @keyframes light {
    from {
      background: var(--surface-3);
    }
  }
</style>
