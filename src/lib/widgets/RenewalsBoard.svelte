<script lang="ts">
  // Renewals: the top of the departures board, as many rows as fit, each
  // with how long is left and, on a wide card, the board's remark settling
  // like a split-flap board.
  import { daysUntil } from "../format";
  import Flap from "../renewals/Flap.svelte";
  import { remark, stateOf, tinySpan } from "../renewals/model";
  import { renewals } from "../renewals/state.svelte";
  import { paths } from "../router.svelte";
  import Widget from "./Widget.svelte";

  let { box }: { box: { width: number; height: number } } = $props();

  const small = $derived(box.height <= 130);
  /** A row is 34px. */
  const fit = $derived(Math.max(1, Math.floor((box.height - (small ? 24 : 36) - 22) / 34)));
  const rows = $derived(
    renewals.sorted.filter((r) => !["renewed", "ended"].includes(stateOf(r, renewals.today))).slice(0, fit),
  );
  const overdue = $derived(renewals.needing.filter((r) => stateOf(r, renewals.today) === "overdue").length);
  /** The remark shows when there's room for it beside the name. */
  const remarks = $derived(box.width >= 300);
</script>

<Widget name="Renewals">
  {#snippet meta()}
    {#if overdue}<span class="late">{overdue} overdue</span>{:else if renewals.needing.length}<b
        >{renewals.needing.length}</b
      > need you{/if}
  {/snippet}
  {#if renewals.list && !renewals.list.length}
    <p class="none few-lines">Add a passport or a policy on <a href={paths.renewals()}>Renewals</a>.</p>
  {:else}
    <div class="rows">
      {#each rows as r, i (r.id)}
        <a class="row {stateOf(r, renewals.today)}" class:remarks href={paths.renewals(r.id)}>
          <span class="mono in">{tinySpan(daysUntil(r.date, renewals.today))}</span>
          <span class="name one-line">{r.name}</span>
          {#if remarks}<span class="mono remark"><Flap text={remark(r, renewals.today)} delay={300 + i * 90} tiles /></span>{/if}
        </a>
      {/each}
    </div>
  {/if}
</Widget>

<style>
  .late {
    color: var(--danger);
  }

  .none {
    font-size: 13px;
    color: var(--faint);
  }

  .none a {
    color: var(--accent);
  }

  .rows {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin: 0 -8px;
  }

  .row {
    display: grid;
    grid-template-columns: 40px minmax(0, 1fr);
    align-items: center;
    gap: 10px;
    height: 32px;
    padding: 0 8px;
    border-radius: var(--radius-s);
    background: var(--surface-1);
    color: var(--text);
    font-size: 13px;
  }

  .row.remarks {
    grid-template-columns: 40px minmax(0, 1fr) auto;
  }

  .row:hover {
    background: var(--surface-3);
  }

  .in {
    font-size: 12px;
    color: var(--text-strong);
  }

  .remark {
    font-size: 10px;
    color: var(--faint);
  }

  .overdue .in,
  .overdue .remark {
    color: var(--danger);
  }

  .now .in,
  .now .remark {
    color: var(--accent);
  }
</style>
