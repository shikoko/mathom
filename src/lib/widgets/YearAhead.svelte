<script lang="ts">
  // Year ahead: every renewal in the months ahead as a light on a line from
  // today, the ones that need you lit and named first.
  import { daysUntil } from "../format";
  import { stateOf, tinySpan } from "../renewals/model";
  import { renewals } from "../renewals/state.svelte";
  import { paths } from "../router.svelte";
  import Timeline, { type TimelinePoint } from "./Timeline.svelte";
  import Widget from "./Widget.svelte";

  let { box }: { box: { width: number; height: number } } = $props();

  /** A year on a wide card, a third of one on a narrow card. */
  const range = $derived(box.width >= 520 ? 365 : 120);

  const points = $derived(
    renewals.sorted.flatMap((r): TimelinePoint[] => {
      const state = stateOf(r, renewals.today);
      const days = daysUntil(r.date, renewals.today);
      if (state === "renewed" || state === "ended" || days > range) return [];
      return [
        {
          id: r.id,
          name: r.name,
          days,
          href: paths.renewals(r.id),
          left: days < 0 ? `${-days}d late` : tinySpan(days),
          tone: state === "overdue" ? "late" : state === "now" ? "now" : null,
        },
      ];
    }),
  );
</script>

<Widget name="Year ahead">
  {#snippet meta()}
    {#if renewals.needing.length}<b>{renewals.needing.length}</b> need you{:else if points.length}<b>{points.length}</b> coming{/if}
  {/snippet}
  {#if points.length}
    <Timeline {points} {range} {box} />
  {:else}
    <p class="none few-lines">Nothing to renew {range === 365 ? "in the year ahead" : "in the months ahead"}.</p>
  {/if}
</Widget>

<style>
  .none {
    font-size: 13px;
    color: var(--faint);
  }
</style>
