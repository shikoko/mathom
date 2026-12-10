<script lang="ts">
  // Totals: how many things you own, what they cost, and how many rooms hold
  // them. Down the card, or across it when it's wide and low. Where they
  // don't all fit, the ones that do show, in that order.
  import type { Overview } from "../api";
  import { figureSize, monoWidth } from "../fit";
  import { money } from "../format";

  let { overview, box }: { overview: Overview | null; box: { width: number; height: number } } = $props();

  const all = $derived([
    { name: "Items", value: overview ? String(overview.itemCount) : "–" },
    { name: "Value", value: overview ? money(overview.totalValueCents, overview.currency) : "–" },
    { name: "Rooms", value: overview ? String(overview.roomCount) : "–" },
  ]);
  const label = (name: string) => monoWidth(name, 10, 0.08);

  const wide = $derived(box.width > box.height * 2.4);
  const short = $derived(box.height <= 140);
  const inner = $derived(box.width - (wide ? 36 : short || box.width <= 200 ? 28 : 36));

  /** The readouts that fit, and how big their figures are. */
  const fit = $derived.by(() => {
    if (wide) {
      // Across: each takes the width of its name or figure, 24px apart.
      for (const px of [20, 16]) {
        const shown: typeof all = [];
        let used = -24;
        for (const r of all) {
          const w = Math.max(label(r.name), monoWidth(r.value, px)) + 24;
          if (used + w <= inner) {
            shown.push(r);
            used += w;
          }
        }
        if (shown.length) return { shown, px };
      }
      return { shown: all.slice(0, 1), px: figureSize(all[0].value, inner, 16) };
    }
    // Down: a row each, under the title when there's room for it.
    const room = box.height - (short ? 20 : 36) - (short ? 0 : 22);
    const rows = Math.max(1, Math.floor((room + 2) / ((short ? 22 : 26) + 2)));
    const shown = all.slice(0, rows);
    const px = Math.min(...shown.map((r) => figureSize(r.value, inner - label(r.name) - 12, 16, 10)));
    return { shown, px };
  });
</script>

<div class="totals" class:wide class:short>
  <h2 class="label one-line">Totals</h2>
  <div class="readouts" style:--px="{fit.px}px">
    {#each fit.shown as r (r.name)}
      <div class="readout"><span class="label">{r.name}</span><span class="mono">{r.value}</span></div>
    {/each}
  </div>
</div>

<style>
  .totals {
    height: 100%;
    display: flex;
    flex-direction: column;
    padding: 18px;
  }

  h2 {
    margin-bottom: 8px;
    font-weight: 400;
  }

  .readouts {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .readout {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 12px;
    min-height: 26px;
    white-space: nowrap;
  }

  .readout .label {
    font-size: 10px;
    color: var(--faint);
  }

  .readout .mono {
    font-size: var(--px);
    color: var(--text-strong);
  }

  /* Short, the totals drop their title to keep the figures. */
  .short {
    justify-content: center;
    padding: 10px 14px;
  }

  .short h2 {
    display: none;
  }

  .short .readout {
    min-height: 22px;
  }

  /* Wide and low, the totals read across like a readout. */
  .totals.wide {
    flex-direction: row;
    align-items: center;
    gap: 24px;
    padding: 0 18px;
  }

  .totals.wide h2 {
    display: none;
  }

  .totals.wide .readouts {
    flex: 1;
    flex-direction: row;
    justify-content: space-between;
    gap: 24px;
  }

  .totals.wide .readout {
    flex-direction: column;
    justify-content: center;
    gap: 6px;
  }

  .totals.wide .readout .mono {
    line-height: 1;
  }
</style>
