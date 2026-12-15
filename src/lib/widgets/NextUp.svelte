<script lang="ts">
  // Next up: the next renewal that needs you, big, with what to do about it
  // right there: say it's done, or put it off for a week. The arrows go
  // through the rest. When nothing needs you, the next to come.
  import Icon from "../components/Icon.svelte";
  import { figureSize } from "../fit";
  import { daysUntil } from "../format";
  import { doneWord, sentence, span, stateOf } from "../renewals/model";
  import { renewals } from "../renewals/state.svelte";
  import { paths } from "../router.svelte";
  import Widget from "./Widget.svelte";

  let { box }: { box: { width: number; height: number } } = $props();

  let at = $state(0);
  const list = $derived(renewals.needing);
  const upcoming = $derived(
    renewals.sorted.find((r) => !["renewed", "ended"].includes(stateOf(r, renewals.today))) ?? null,
  );
  const r = $derived(list.length ? list[at % list.length] : upcoming);
  const days = $derived(r ? daysUntil(r.date, renewals.today) : 0);
  const left = $derived(span(days));
  const figure = $derived(`${days < 0 ? "-" : ""}${left.value}`);
  const unit = $derived(`${left.unit}${left.value === 1 ? "" : "s"}`);

  const small = $derived(box.height <= 150);
  /** Buttons when there's room for both, a line under the name when there's room for it. */
  const buttons = $derived(box.height >= 190 && box.width >= 200);
  const subShown = $derived(box.height >= 160);
  const size = $derived(figureSize(figure, Math.max(box.width - 36 - 60, 30), small ? 28 : 40, 18));
</script>

<Widget name="Next up">
  {#snippet meta()}
    {#if list.length > 1}
      <span class="pager">
        <button aria-label="Back" onclick={() => (at = (at + list.length - 1) % list.length)}>‹</button>
        <b>{(at % list.length) + 1}</b>/{list.length}
        <button aria-label="Next" onclick={() => (at = (at + 1) % list.length)}>›</button>
      </span>
    {/if}
  {/snippet}
  {#if r}
    {#key r.id}
      <a class="body {stateOf(r, renewals.today)}" href={paths.renewals(r.id)}>
        <span class="count mono" style:font-size="{size}px">{figure}<small> {unit}</small></span>
        <span class="name one-line">{r.name}</span>
        {#if subShown}<span class="sub one-line">{list.length ? sentence(r, renewals.today) : `Nothing needs you now`}</span>{/if}
      </a>
      {#if buttons && list.length}
        <div class="actions">
          <a class="btn primary" href={paths.renewals(r.id)}><Icon name="check" size={13} />{doneWord(r)}…</a>
          {#if !r.fromItem}<button class="btn" onclick={() => renewals.snooze(r)}>In a week</button>{/if}
        </div>
      {/if}
    {/key}
  {:else}
    <p class="none few-lines">Nothing to renew yet.</p>
  {/if}
</Widget>

<style>
  .pager {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  .pager button {
    width: 18px;
    height: 18px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-s);
    background: var(--surface-3);
    color: var(--text-2);
    line-height: 1;
  }

  .body {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 3px;
    color: inherit;
    animation: rise 300ms ease-out;
  }

  .count {
    line-height: 1;
    color: var(--text-strong);
  }

  .count small {
    font-size: 13px;
    color: var(--muted);
  }

  .overdue .count {
    color: var(--danger);
  }

  .now .count {
    color: var(--accent);
  }

  .name {
    margin-top: 6px;
    font-size: 15px;
    font-weight: 500;
    color: var(--text-strong);
  }

  .sub {
    font-size: 12px;
    color: var(--faint);
  }

  .none {
    font-size: 13px;
    color: var(--faint);
  }

  .actions {
    display: flex;
    gap: 6px;
  }

  .actions .btn {
    height: 32px;
    padding: 0 10px;
    font-size: 12px;
  }

  .actions .btn:not(.primary) {
    background: var(--surface-3);
  }

  @keyframes rise {
    from {
      opacity: 0;
      transform: translateY(4px);
    }
  }
</style>
