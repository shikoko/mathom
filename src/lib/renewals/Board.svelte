<script lang="ts">
  // The departures board: every renewal on one board, soonest first, with
  // a remark that says what to do, settling like a split-flap board. As
  // the board gets narrower it drops How often, then Kind, then Kept in.
  import type { Renewal } from "../api";
  import { daysUntil, placeLabel } from "../format";
  import Flap from "./Flap.svelte";
  import { dayMonth, everyText, kindName, remark, shortSpan, stateOf } from "./model";
  import { renewals } from "./state.svelte";

  let { rows, open, onopen }: { rows: Renewal[]; open: string | null; onopen: (r: Renewal) => void } = $props();
</script>

<div class="board" role="table" aria-label="Renewals">
  <div class="row head" role="row">
    <span class="label" role="columnheader">Date</span>
    <span class="label" role="columnheader">In</span>
    <span class="label" role="columnheader">Renewal</span>
    <span class="label c-kind" role="columnheader">Kind</span>
    <span class="label c-kept" role="columnheader">Kept in</span>
    <span class="label c-every" role="columnheader">Repeats</span>
    <span class="label" role="columnheader">Remarks</span>
  </div>
  <div class="rows" role="rowgroup">
    {#each rows as r, i (r.id)}
      {@const status = stateOf(r, renewals.today)}
      {@const days = daysUntil(r.date, renewals.today)}
      <button
        class="row {status}"
        class:lit={renewals.lit === r.id}
        class:open={open === r.id}
        role="row"
        aria-current={open === r.id ? "true" : undefined}
        onclick={() => onopen(r)}
      >
        <span class="mono date" role="cell">{dayMonth(r.date).toUpperCase()}</span>
        <span class="mono in" role="cell"><Flap text={shortSpan(days)} delay={Math.min(i, 14) * 70} /></span>
        <span class="name one-line" role="cell">{r.name}</span>
        <span class="mono small c-kind one-line" role="cell">{kindName(r.kind).toUpperCase()}</span>
        <span class="kept c-kept one-line" role="cell">{placeLabel(r.placePath, "—")}</span>
        <span class="mono small c-every one-line" role="cell">{everyText(r.every).toUpperCase()}</span>
        <span class="mono remark" role="cell">
          {#if status === "overdue" || status === "now"}<i class="blink" aria-hidden="true"></i>{/if}
          <Flap text={remark(r, renewals.today)} delay={200 + Math.min(i, 14) * 70} tiles />
        </span>
      </button>
    {/each}
  </div>
</div>

<style>
  .board {
    container-type: inline-size;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .rows {
    display: flex;
    flex-direction: column;
    gap: 2px;
    border-radius: var(--radius-l);
    overflow: hidden;
  }

  .row {
    display: grid;
    grid-template-columns: 70px 74px minmax(160px, 1.6fr) 118px minmax(120px, 1.2fr) 128px 140px;
    align-items: center;
    gap: 14px;
    min-height: 42px;
    padding: 0 16px 0 20px;
    border: 0;
    background: var(--surface-1);
    color: var(--text);
    text-align: left;
    font-size: 13px;
  }

  .row.head {
    min-height: 26px;
    background: transparent;
  }

  .rows .row:hover,
  .row.open {
    background: var(--surface-3);
  }

  .row.lit {
    animation: lit 2.4s ease-out;
  }

  @keyframes lit {
    0%,
    40% {
      background: var(--accent-floor);
    }
  }

  .date {
    color: var(--text-2);
  }

  .in {
    color: var(--text-strong);
  }

  .name {
    font-weight: 500;
    color: var(--text-strong);
  }

  .small {
    font-size: 11px;
    letter-spacing: var(--caps);
    color: var(--faint);
  }

  .kept {
    font-size: 12px;
    color: var(--text-2);
  }

  .remark {
    position: relative;
    display: flex;
    align-items: center;
    font-size: 11px;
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

  .renewed .remark {
    color: var(--ok);
  }

  .renewed .name,
  .renewed .in,
  .renewed .date,
  .ended .name,
  .ended .in,
  .ended .date {
    color: var(--muted);
  }

  /* A light that blinks beside what needs you. */
  .blink {
    position: absolute;
    left: -12px;
    width: 6px;
    height: 6px;
    border-radius: 1px;
    background: currentColor;
    animation: blink 1.06s steps(1, end) infinite;
  }

  @keyframes blink {
    50% {
      opacity: 0;
    }
  }

  @container (max-width: 940px) {
    .row {
      grid-template-columns: 70px 74px minmax(160px, 1.6fr) 118px minmax(120px, 1.2fr) 140px;
    }

    .c-every {
      display: none;
    }
  }

  @container (max-width: 800px) {
    .row {
      grid-template-columns: 70px 74px minmax(140px, 1.6fr) minmax(110px, 1.2fr) 140px;
    }

    .c-kind {
      display: none;
    }
  }

  @container (max-width: 620px) {
    .row {
      grid-template-columns: 64px 70px minmax(0, 1fr) 132px;
    }

    .c-kept {
      display: none;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .blink,
    .row.lit {
      animation: none;
    }
  }
</style>
