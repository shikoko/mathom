<script lang="ts">
  // Activity: everything AI apps changed in the last 30 days, in batches of
  // changes made close together. Undo one change, or what's left of a batch.
  // The house shows where the change you point at happened.
  import { onMount } from "svelte";
  import { api, type AiChange, type Place } from "../api";
  import { app } from "../app.svelte";
  import Icon from "../components/Icon.svelte";
  import { drawn } from "../motion";
  import { paths } from "../router.svelte";
  import ChangeHouse from "./ChangeHouse.svelte";
  import ChangeLine from "./ChangeLine.svelte";
  import { batches, clock, when } from "./model";
  import { activity } from "./state.svelte";

  let places = $state<Place[]>([]);
  /** What AI apps may do: nothing, read, or change things too. */
  let allowed = $state<"off" | "read" | "change" | null>(null);

  onMount(() => {
    Promise.all([activity.load(), api.aiApps().then((a) => (allowed = !a.on ? "off" : a.changes ? "change" : "read"))])
      .catch(app.fail)
      .finally(drawn);
  });

  $effect(() => {
    void app.version;
    api.places().then((p) => (places = p), app.fail);
  });

  // What's on screen counts as seen, new changes included.
  $effect(() => {
    void activity.list;
    activity.look();
  });

  const shownBatches = $derived(batches(activity.list));
  let pointed = $state<string | null>(null);
  const change = $derived<AiChange | null>(
    activity.list.find((c) => c.id === pointed) ?? shownBatches[0]?.changes.find((c) => c.placeId) ?? null,
  );

  function undoAllLabel(left: number, all: number): string {
    if (left === 0) return "All undone";
    if (left === 1 && all === 1) return "Undo";
    return left === all ? `Undo all ${left}` : `Undo the ${left} left`;
  }
</script>

<div class="screen">
  <div class="top">
    <h1>Activity</h1>
    <p class="lead">What AI apps changed in your library. Undo any of it for 30 days.</p>
    <a class="btn" href={paths.settings("assistant")}><Icon name="settings" size={15} /> AI apps</a>
  </div>
  {#if shownBatches.length}
    <div class="body">
      <div class="batches">
        {#each shownBatches as batch (batch.id)}
          <section class="batch" aria-label="{batch.app}, {when(batch.first)}">
            <header>
              <span class="app mono">{batch.app.toUpperCase()}</span>
              <span class="when">{when(batch.first)}</span>
              <span class="count mono">{batch.changes.length} CHANGE{batch.changes.length === 1 ? "" : "S"}</span>
              <button
                class="btn undo-all"
                disabled={batch.left === 0 || activity.busy.includes(batch.id)}
                onclick={() => void activity.undoBatch(batch.id)}
              >
                <Icon name="turn" size={14} />
                {undoAllLabel(batch.left, batch.changes.length)}
              </button>
            </header>
            <div class="rows">
              {#each batch.changes as c (c.id)}
                <div
                  class="row"
                  class:pointed={change?.id === c.id}
                  role="presentation"
                  onpointerenter={() => (pointed = c.id)}
                  onfocusin={() => (pointed = c.id)}
                >
                  <span class="time mono">{clock(c.madeAt)}</span>
                  <div class="line"><ChangeLine change={c} /></div>
                  {#if c.undone}
                    <span class="state mono">UNDONE</span>
                  {:else}
                    <button
                      class="btn small"
                      disabled={activity.busy.includes(c.id)}
                      onclick={() => void activity.undo(c)}
                    >
                      <Icon name="turn" size={13} /> Undo
                    </button>
                  {/if}
                </div>
              {/each}
            </div>
          </section>
        {/each}
      </div>
      <aside class="side" aria-hidden="true">
        <div class="house">
          {#if places.length}<ChangeHouse {places} {change} />{/if}
        </div>
        {#if change}
          {@const place = change.fields.find((f) => f.label === "Place")}
          <div class="caption mono one-line">
            {#if change.kind === "move_item" && place}
              {place.before ?? "No place"} → {place.after ?? "No place"}
            {:else}
              {change.name}
            {/if}
          </div>
        {/if}
      </aside>
    </div>
  {:else}
    <div class="empty">
      <p class="mono">NOTHING CHANGED YET</p>
      <p>
        {#if allowed === "off"}
          AI apps are off. Turn them on in <a href={paths.settings("assistant")}>AI apps</a>, with Changes, to let them
          add and move things when you ask.
        {:else if allowed === "read"}
          AI apps can only read your library. Turn on Changes in <a href={paths.settings("assistant")}>AI apps</a> to let
          them add and move things when you ask.
        {:else}
          When an AI app adds, moves or fixes something, it shows here for 30 days, with Undo.
        {/if}
      </p>
    </div>
  {/if}
</div>

<style>
  .screen {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding: 20px 24px 100px;
    overflow-y: auto;
  }

  .top {
    display: flex;
    align-items: baseline;
    gap: 16px;
  }

  h1 {
    font-size: 30px;
    font-weight: 600;
    letter-spacing: -0.02em;
  }

  .lead {
    flex: 1;
    margin: 0;
    font-size: 14px;
    color: var(--muted);
  }

  .body {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 400px;
    gap: 16px;
    align-items: start;
  }

  .batches {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .batch {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px 16px 10px;
    border-radius: var(--radius-l);
    background: var(--surface-1);
  }

  header {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .app {
    padding: 3px 7px;
    border-radius: var(--radius-s);
    background: var(--accent-floor);
    color: var(--accent);
    font-size: 10px;
    letter-spacing: var(--caps);
  }

  .when {
    font-size: 14px;
    color: var(--text);
  }

  .count {
    margin-left: auto;
    font-size: 10.5px;
    letter-spacing: var(--caps);
    color: var(--faint);
  }

  .undo-all {
    gap: 6px;
    height: 32px;
  }

  .rows {
    display: flex;
    flex-direction: column;
  }

  .row {
    display: flex;
    align-items: flex-start;
    gap: 14px;
    padding: 12px 10px;
    border-radius: var(--radius);
  }

  .row + .row {
    box-shadow: 0 -1px 0 var(--surface-2);
  }

  .row.pointed {
    background: var(--surface-2);
  }

  .time {
    flex: none;
    width: 64px;
    white-space: nowrap;
    margin-top: 4px;
    font-size: 11px;
    color: var(--faint);
  }

  .line {
    flex: 1;
    min-width: 0;
  }

  .small {
    flex: none;
    gap: 6px;
    height: 30px;
    font-size: 13px;
  }

  .state {
    flex: none;
    margin-top: 6px;
    font-size: 10px;
    letter-spacing: var(--caps);
    color: var(--faint);
  }

  .side {
    position: sticky;
    top: 0;
    display: flex;
    flex-direction: column;
    border-radius: var(--radius-l);
    background: var(--surface-1);
    overflow: hidden;
  }

  .house {
    position: relative;
    display: flex;
    height: 340px;
  }

  .caption {
    padding: 10px 14px 14px;
    font-size: 11px;
    letter-spacing: 0.04em;
    color: var(--muted);
  }

  .empty {
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-width: 520px;
    padding: 28px 0;
    color: var(--muted);
    font-size: 14px;
  }

  .empty p {
    margin: 0;
  }

  .empty .mono {
    font-size: 11px;
    letter-spacing: var(--caps);
    color: var(--faint);
  }

  .empty a {
    color: var(--accent);
  }
</style>
