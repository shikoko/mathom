<script lang="ts">
  // Renewals: passports and ID cards that end, policies and subscriptions
  // that renew by themselves, services that fall due, and the warranties
  // on your things, on one departures board, soonest first. Picking one
  // opens it beside the board; its address says which, so Home's widgets
  // can open one.
  import { onMount } from "svelte";
  import type { Renewal } from "../api";
  import Icon from "../components/Icon.svelte";
  import { plural } from "../format";
  import { drawn } from "../motion";
  import { paths, replaceQuietly } from "../router.svelte";
  import Board from "./Board.svelte";
  import Hero from "./Hero.svelte";
  import { KINDS, stateOf } from "./model";
  import Panel from "./Panel.svelte";
  import RenewalForm from "./RenewalForm.svelte";
  import { renewals } from "./state.svelte";

  /** The renewal to open, from the address: #/renewals/<id>. */
  let { id = null }: { id?: string | null } = $props();

  let open = $state<string | null>(null);
  $effect.pre(() => {
    open = id;
  });
  const opened = $derived(renewals.byId(open));

  let kind = $state<Renewal["kind"] | null>(null);
  const rows = $derived(renewals.sorted.filter((r) => !kind || r.kind === kind));

  onMount(() => {
    renewals.start();
    if (renewals.list) drawn();
    else void renewals.load().then(drawn);
  });

  function show(r: Renewal | null) {
    open = r?.id ?? null;
    replaceQuietly(paths.renewals(open));
  }

  const overdue = $derived((renewals.list ?? []).filter((r) => stateOf(r, renewals.today) === "overdue").length);
  const summary = $derived.by(() => {
    const all = renewals.list?.length ?? 0;
    const need = renewals.needing.length;
    if (!need) return `Nothing needs you now · ${all} in all`;
    return `${plural(need, "thing")} to deal with${overdue ? `, ${overdue} overdue` : ""} · ${all} in all`;
  });
</script>

<div class="screen">
  <div class="head">
    <div>
      <h1>Renewals</h1>
      {#if renewals.list?.length}<p class="muted">{summary}</p>{/if}
    </div>
    <div class="actions">
      <a class="btn" href={paths.settings("reminders")}><Icon name="bell" size={15} />Reminders</a>
      <button class="btn primary" onclick={() => (renewals.form = { editing: null })}><Icon name="plus" size={15} />Add</button>
    </div>
  </div>

  {#if renewals.list && renewals.list.length === 0}
    <div class="empty card">
      <p class="lead">Nothing to renew yet.</p>
      <p class="muted">
        Add a passport, a policy or a service that comes round, and MATHOM reminds you before its day. The warranties on your
        things show here by themselves.
      </p>
      <button class="btn primary" onclick={() => (renewals.form = { editing: null })}><Icon name="plus" size={15} />Add a renewal</button>
    </div>
  {:else if renewals.list}
    <Hero onopen={show} />

    <div class="chips" role="group" aria-label="Show">
      <button class="chip" aria-pressed={kind === null} onclick={() => (kind = null)}>
        All<span class="mono count">{renewals.list.length}</span>
      </button>
      {#each KINDS as k (k.id)}
        {@const n = renewals.list.filter((r) => r.kind === k.id).length}
        {#if n}
          <button class="chip" aria-pressed={kind === k.id} onclick={() => (kind = kind === k.id ? null : k.id)}>
            {k.name}<span class="mono count">{n}</span>
          </button>
        {/if}
      {/each}
    </div>

    <div class="stage" class:with-panel={!!opened}>
      <Board {rows} {open} onopen={(r) => show(open === r.id ? null : r)} />
      {#if opened}
        {#key opened.id}
          <Panel renewal={opened} onclose={() => show(null)} />
        {/key}
      {/if}
    </div>
  {/if}
</div>

{#if renewals.form}
  <RenewalForm
    editing={renewals.form.editing}
    onclose={() => (renewals.form = null)}
    onsaved={(r) => {
      renewals.form = null;
      kind = null;
      show(r);
    }}
  />
{/if}

<style>
  .screen {
    display: flex;
    flex-direction: column;
    gap: 18px;
    padding: 20px 24px 8px;
  }

  .head {
    display: flex;
    flex-wrap: wrap;
    gap: 16px;
    justify-content: space-between;
    align-items: flex-end;
  }

  h1 {
    font-size: 30px;
    font-weight: 600;
    letter-spacing: -0.02em;
  }

  .head p {
    margin-top: 6px;
    font-size: 14px;
  }

  .actions {
    display: flex;
    gap: 8px;
  }

  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .count {
    font-size: 11px;
    color: var(--faint);
  }

  .stage {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-items: start;
    gap: 14px;
  }

  .stage.with-panel {
    grid-template-columns: minmax(0, 1fr) auto;
  }

  .empty {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
    max-width: 560px;
    padding: 22px;
  }

  .empty .lead {
    font-size: 16px;
    font-weight: 500;
    color: var(--text-strong);
  }

  .empty .muted {
    font-size: 14px;
    line-height: 1.5;
  }
</style>
