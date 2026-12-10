<script lang="ts">
  // For insurance: what it would cost to replace everything, rolled up on an
  // odometer, and how much of it a receipt could prove.
  import { figureSize, textWidth } from "../fit";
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
  const withText = $derived(`${money(proved, currency)} with receipts`);
  const withoutText = $derived(`${money(total - proved, currency)} without`);

  /**
   * What fits, biggest first: the figure as large as the card allows, the
   * keys side by side or one over the other, then the caption and the note
   * on warranties. A short card drops the caption, then the second key.
   */
  const fit = $derived.by(() => {
    const small = box.height <= 130;
    const gap = small ? 6 : 8;
    const inner = box.width - (small || box.width <= 200 ? 28 : 36);
    const room = box.height - (small ? 24 : 36) - 14 - 2 * gap;
    const across = Math.min(box.height * 0.3, figureSize(text, inner, 54, 0));
    const sideBySide = textWidth(withText, 11) + textWidth(withoutText, 11) + 36 <= inner;
    let second = true;
    let caption = true;
    const proof = () => (sideBySide || !second ? 28 : 46);
    let big = Math.min(across, room - proof() - 20);
    if (big < 26) {
      caption = false;
      big = Math.min(across, room - proof());
    }
    if (big < 22 && !sideBySide) {
      second = false;
      big = Math.min(across, room - proof());
    }
    big = Math.max(16, big);
    const foot = !!covered && room - proof() - big - (caption ? 20 : 0) >= gap + 16;
    return { big, caption, second, foot };
  });
</script>

<Widget name="For insurance">
  {#snippet meta()}{#if stats?.itemCount}{plural(stats.itemCount, "thing")}{/if}{/snippet}
  {#if total}
    <div class="figure">
      {#key text}
        <span class="odometer mono" style:font-size="{fit.big}px" role="img" aria-label={text}>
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
      {#if fit.caption}<span class="caption one-line">to replace everything</span>{/if}
    </div>
    <div class="proof">
      <div class="split"><i style:width="{share * 100}%"></i></div>
      <div class="keys">
        <span class="key"><i class="lit"></i><span class="one-line">{withText}</span></span>
        {#if fit.second}<span class="key"><i></i><span class="one-line">{withoutText}</span></span>{/if}
      </div>
    </div>
    {#if fit.foot}
      <p class="foot one-line"><b>{money(covered, currency)}</b> of it is still under warranty</p>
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

  /* Side by side when they fit, one over the other when they don't. */
  .keys {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 4px 12px;
    font-size: 11px;
    line-height: 14px;
    color: var(--muted);
  }

  .key {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    max-width: 100%;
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
