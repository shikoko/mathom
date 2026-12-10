<script lang="ts">
  // One figure, like how many things you own: its name, then the number, as
  // big as the card lets it be. One row high it reads across, or, where
  // that doesn't fit, the name sits small over the number.
  import { figureSize, monoWidth } from "../fit";

  let { name, value, box }: { name: string; value: string; box: { width: number; height: number } } = $props();

  const low = $derived(box.height <= 84);
  const label = $derived(monoWidth(name, 11, 0.08));
  const across = $derived(low && label + 12 + monoWidth(value, 16) <= box.width - 32);
  const tight = $derived((low && !across) || label > box.width - 36);

  const px = $derived(
    across
      ? figureSize(value, box.width - 32 - label - 12, 20, 16)
      : tight && low
        ? Math.min(figureSize(value, box.width - 20, 20, 10), box.height - 12 - 12 - 4)
        : tight
          ? Math.min(40, Math.max(18, box.height * 0.3), figureSize(value, box.width - 20, 40, 10))
        : Math.min(56, Math.max(18, box.height * 0.3), figureSize(value, box.width - 36, 56, 10)),
  );
</script>

<div class="stat" class:across class:tight>
  <h2 class="label one-line">{name}</h2>
  <div class="value mono" style:font-size="{px}px">{value}</div>
</div>

<style>
  .stat {
    height: 100%;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 18px;
  }

  h2 {
    margin-bottom: 8px;
    font-weight: 400;
  }

  .value {
    line-height: 1;
    letter-spacing: -0.03em;
    color: var(--text-strong);
    white-space: nowrap;
  }

  /* One row high, the figure reads across: its name, then the number. */
  .across {
    flex-direction: row;
    align-items: center;
    gap: 12px;
    padding: 0 16px;
  }

  .across h2 {
    margin: 0;
  }

  /* Too narrow for that, the name sits small over the number. */
  .tight {
    justify-content: center;
    gap: 2px;
    padding: 6px 10px;
  }

  .tight h2 {
    margin: 0;
    font-size: 10px;
    line-height: 12px;
  }
</style>
