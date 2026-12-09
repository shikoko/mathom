<script lang="ts">
  // For insurance: what it would cost to replace everything, rolled up on an
  // odometer, and how much of it a receipt could prove.
  import { money, plural } from "../format";
  import type { WidgetProps } from "./types";
  import Widget from "./Widget.svelte";

  let { stats, box }: WidgetProps = $props();

  const currency = $derived(stats?.currency ?? "EUR");
  const total = $derived(stats?.value.totalCents ?? 0);
  const proved = $derived(stats?.value.withReceiptCents ?? 0);
  const covered = $derived(stats?.value.underWarrantyCents ?? 0);
  const text = $derived(money(total, currency));
  const share = $derived(total ? proved / total : 0);
  const big = $derived(Math.max(24, Math.min(54, box.height * 0.26, box.width / (text.length * 0.75))));
</script>

<Widget name="For insurance">
  {#snippet meta()}{#if stats?.itemCount}{plural(stats.itemCount, "thing")}{/if}{/snippet}
  {#if total}
    <div class="figure">
      {#key text}
        <span class="odometer mono" style:font-size="{big}px" role="img" aria-label={text}>
          {#each text.split("") as ch, i (i)}
            {#if /\d/.test(ch)}
              <span class="window"
                ><span class="strip" style:--to="-{10 + Number(ch)}em" style:animation-delay="{i * 70}ms"
                  >{#each { length: 20 } as _, n (n)}<span>{n % 10}</span>{/each}</span
                ></span
              >
            {:else}
              <span class="sep">{ch}</span>
            {/if}
          {/each}
        </span>
      {/key}
      <span class="caption">to replace everything</span>
    </div>
    <div class="proof">
      <div class="split"><i style:width="{share * 100}%"></i></div>
      <div class="keys">
        <span><i class="lit"></i>{money(proved, currency)} with receipts</span>
        <span><i></i>{money(total - proved, currency)} without</span>
      </div>
    </div>
    {#if box.height > 190 && covered}
      <p class="foot"><b>{money(covered, currency)}</b> of it is still under warranty</p>
    {/if}
  {:else}
    <p class="none">Add what things cost to see what it would take to replace them.</p>
  {/if}
</Widget>

<style>
  .figure {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .odometer {
    display: flex;
    height: 1em;
    line-height: 1;
    letter-spacing: -0.02em;
    color: var(--text-strong);
  }

  .window {
    display: inline-block;
    height: 1em;
    overflow: hidden;
  }

  .strip {
    display: flex;
    flex-direction: column;
    transform: translateY(var(--to));
    animation: roll 1500ms cubic-bezier(0.2, 0.75, 0.15, 1) both;
  }

  .strip span {
    height: 1em;
  }

  .sep {
    color: var(--muted);
  }

  .caption {
    font-size: 12px;
    color: var(--faint);
  }

  .proof {
    margin-top: auto;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .split {
    height: 6px;
    border-radius: 1px;
    background: var(--surface-4);
    overflow: hidden;
  }

  .split i {
    display: block;
    height: 100%;
    background: var(--accent);
    transform-origin: left;
    animation: grow 900ms 900ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
  }

  .keys {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    font-size: 11px;
    color: var(--muted);
    white-space: nowrap;
  }

  .keys span {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .keys i {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: 1px;
    background: var(--surface-4);
  }

  .keys i.lit {
    background: var(--accent);
  }

  .foot {
    font-size: 12px;
    color: var(--muted);
  }

  .foot b {
    font-weight: 400;
    color: var(--text-2);
  }

  .none {
    font-size: 13px;
    color: var(--faint);
  }

  @keyframes roll {
    from {
      transform: translateY(0);
    }
  }

  @keyframes grow {
    from {
      transform: scaleX(0);
    }
  }
</style>
