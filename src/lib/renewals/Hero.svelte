<script lang="ts">
  // Over the board: the one to deal with next as the screen's LED figure,
  // turning to the next every few seconds when more than one needs you, and
  // beside it how many are overdue, need you now, come soon and come later.
  import type { Renewal } from "../api";
  import { daysUntil, placeLabel } from "../format";
  import { ticker } from "../widgets/motion.svelte";
  import Led from "./Led.svelte";
  import { sentence, span, stateOf } from "./model";
  import { renewals } from "./state.svelte";

  let { onopen }: { onopen: (r: Renewal) => void } = $props();

  const turn = ticker(5000);
  const needing = $derived(renewals.needing);
  /** What it shows: one that needs you, or failing that the next to come. */
  const hero = $derived(
    needing.length
      ? needing[turn.n % needing.length]
      : (renewals.sorted.find((r) => !["renewed", "ended"].includes(stateOf(r, renewals.today))) ?? null),
  );
  const days = $derived(hero ? daysUntil(hero.date, renewals.today) : 0);
  const left = $derived(span(days));
  const UNITS = { day: "DAYS", week: "WEEKS", month: "MONTHS", year: "YEARS" };
  const unit = $derived(
    days === 0 ? "TODAY" : left.value === 1 ? UNITS[left.unit].slice(0, -1) : UNITS[left.unit],
  );
  const kept = $derived(hero ? placeLabel(hero.placePath, "") : "");

  const counts = $derived.by(() => {
    const n = { overdue: 0, now: 0, soon: 0, later: 0 };
    for (const r of renewals.list ?? []) {
      const state = stateOf(r, renewals.today);
      if (state === "snoozed") n.soon++;
      else if (state in n) n[state as keyof typeof n]++;
    }
    return n;
  });
</script>

{#if hero}
  <div class="top">
    <button class="hero" onclick={() => onopen(hero)}>
      <span class="label">{days < 0 ? "Overdue" : needing.length ? "Next to deal with" : "Next to come"}</span>
      <span class="figure">
        <Led text={String(left.value).padStart(2, " ")} cell={7} gap={2} tone={days < 0 ? "danger" : "accent"} />
        <span class="unit mono" class:late={days < 0}>{unit}{days < 0 ? " LATE" : ""}</span>
      </span>
      {#key hero.id}
        <span class="name few-lines">{hero.name}</span>
        <span class="sub one-line">{sentence(hero, renewals.today)}{kept ? ` · kept in ${kept}` : ""}</span>
      {/key}
      {#if needing.length > 1}
        <span class="pager" aria-hidden="true">
          {#each needing as r (r.id)}<i class:on={r.id === hero.id}></i>{/each}
        </span>
      {/if}
    </button>

    <div class="readout">
      <div><span class="label">Overdue</span><b class="mono" class:late={counts.overdue}>{counts.overdue}</b></div>
      <div><span class="label">Deal with now</span><b class="mono" class:on={counts.now}>{counts.now}</b></div>
      <div><span class="label">Next 90 days</span><b class="mono">{counts.soon}</b></div>
      <div><span class="label">Later</span><b class="mono">{counts.later}</b></div>
    </div>
  </div>
{/if}

<style>
  .top {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 14px;
  }

  .hero {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    grid-template-rows: auto auto auto;
    align-items: center;
    column-gap: 22px;
    row-gap: 4px;
    padding: 14px 20px 16px;
    border: 0;
    border-radius: var(--radius-l);
    background: var(--surface-2);
    color: inherit;
    text-align: left;
  }

  .hero:hover {
    background: var(--surface-3);
  }

  .hero .label {
    grid-column: 1 / -1;
  }

  .figure {
    grid-row: 2 / 4;
    display: flex;
    align-items: flex-end;
    gap: 12px;
  }

  .unit {
    font-size: 12px;
    letter-spacing: 0.1em;
    color: var(--accent);
  }

  .unit.late {
    color: var(--danger);
  }

  .name {
    align-self: end;
    font-size: 22px;
    font-weight: 500;
    color: var(--text-strong);
    animation: rise 280ms ease-out;
  }

  .sub {
    align-self: start;
    font-size: 13px;
    color: var(--muted);
    animation: rise 280ms ease-out;
  }

  .pager {
    grid-column: 3;
    grid-row: 2 / 4;
    display: flex;
    gap: 5px;
  }

  .pager i {
    width: 6px;
    height: 6px;
    border-radius: 1px;
    background: var(--surface-5);
  }

  .pager i.on {
    background: var(--accent);
  }

  .readout {
    display: grid;
    grid-template-columns: repeat(2, 150px);
    gap: 2px;
    border-radius: var(--radius-l);
    overflow: hidden;
  }

  .readout div {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 8px;
    padding: 12px 16px;
    background: var(--surface-2);
  }

  .readout b {
    font-size: 26px;
    font-weight: 400;
    color: var(--text-strong);
  }

  .readout b.late {
    color: var(--danger);
  }

  .readout b.on {
    color: var(--accent);
  }

  /* A narrow window puts the figures under the hero. */
  @media (max-width: 1100px) {
    .top {
      grid-template-columns: minmax(0, 1fr);
    }

    .readout {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }

  @keyframes rise {
    from {
      opacity: 0;
      transform: translateY(4px);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .name,
    .sub {
      animation: none;
    }
  }
</style>
