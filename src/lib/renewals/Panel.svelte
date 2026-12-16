<script lang="ts">
  // One renewal, beside the board: when, how often, where its paper is
  // kept, its files, and what you do with it: say it's dealt with (a new
  // date for a one-off), put it off for a week, change it or delete it. A
  // warranty kept on an item is changed on the item's page, and its files
  // are the item's.
  import { cubicOut } from "svelte/easing";
  import { fly } from "svelte/transition";
  import type { Renewal } from "../api";
  import { app } from "../app.svelte";
  import FileList from "../components/FileList.svelte";
  import Icon from "../components/Icon.svelte";
  import { daysUntil, placeLabel, shortDate } from "../format";
  import { paths } from "../router.svelte";
  import {
    doneWord,
    everyText,
    kindName,
    needsNewDate,
    nextDate,
    remindFrom,
    sentence,
    span,
    stateOf,
    type State,
  } from "./model";
  import { renewals } from "./state.svelte";
  import { papers } from "../papers/state.svelte";

  let { renewal: r, onclose }: { renewal: Renewal; onclose: () => void } = $props();

  const STATE_WORD: Record<State, string> = {
    overdue: "Overdue",
    now: "Needs you",
    snoozed: "Put off",
    soon: "Soon",
    later: "Later",
    renewed: "Dealt with",
    ended: "Ended",
  };

  const status = $derived(stateOf(r, renewals.today));
  const days = $derived(daysUntil(r.date, renewals.today));
  const left = $derived(span(days));
  const kept = $derived(placeLabel(r.placePath, ""));
  /** Papers that say this renewal follows their end date, like the passport itself. */
  const linked = $derived((papers.list ?? []).filter((p) => p.renewalId === r.id));
  $effect(() => papers.start());

  /** Saying it's dealt with: the date it moves on to, to check or change. */
  let renewing = $state(false);
  let date = $state("");
  let deleting = $state(false);
  let busy = $state(false);

  function startRenew() {
    date = r.every ? nextDate(r.date, r.every) : "";
    renewing = true;
  }

  async function renew(event: SubmitEvent) {
    event.preventDefault();
    if (needsNewDate(r) && !date) return;
    busy = true;
    await renewals.renew(r, date || null);
    busy = false;
    renewing = false;
  }

  async function remove() {
    busy = true;
    try {
      await renewals.remove(r);
      onclose();
    } catch (error) {
      app.fail(error);
    } finally {
      busy = false;
    }
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.defaultPrevented || renewals.form) return;
    event.preventDefault();
    if (renewing) renewing = false;
    else if (deleting) deleting = false;
    else onclose();
  }

  const unitWord = (n: number, unit: string) => `${unit}${n === 1 ? "" : "s"}`;
</script>

<svelte:window {onkeydown} />

<aside class="panel" aria-label={r.name} in:fly={{ x: 24, duration: 220, easing: cubicOut }}>
  <header>
    <span class="label">{kindName(r.kind)}</span>
    <span class="state mono {status}">{STATE_WORD[status]}</span>
    <button class="btn icon close" aria-label="Close" title="Close" onclick={onclose}><Icon name="close" size={14} /></button>
  </header>

  <h2>{r.name}</h2>

  <div class="when">
    <span class="count mono {status}">{days < 0 ? "-" : ""}{left.value}<small> {unitWord(left.value, left.unit)}</small></span>
    <span class="words">
      <span>{sentence(r, renewals.today)}</span>
      <span class="mono faint">{shortDate(r.date)}</span>
    </span>
  </div>

  {#if renewing}
    <form class="renew" onsubmit={renew}>
      <label>
        <span class="label">{r.verb === "ends" ? "The new one ends" : "Next time"}</span>
        <input type="date" class="mono" bind:value={date} required={needsNewDate(r)} />
      </label>
      {#if r.every}
        <p class="faint">{everyText(r.every)} on from the last. Change it if the new one says otherwise.</p>
      {:else if r.fromItem}
        <p class="faint">This changes the warranty on {r.itemName ?? "its item"}.</p>
      {/if}
      <div class="buttons">
        <button class="btn primary" disabled={busy || (needsNewDate(r) && !date)}>Save</button>
        <button type="button" class="btn" onclick={() => (renewing = false)}>Cancel</button>
      </div>
    </form>
  {:else if status === "renewed" && r.renewedOn}
    <p class="faint">Dealt with {shortDate(r.renewedOn)}. Change the date with Edit if it's wrong.</p>
  {:else}
    <div class="buttons">
      <button class="btn primary" onclick={startRenew}><Icon name="check" size={14} />{doneWord(r)}…</button>
      {#if !r.fromItem && (status === "overdue" || status === "now")}
        <button class="btn" onclick={() => renewals.snooze(r)}>Remind me in a week</button>
      {/if}
    </div>
  {/if}
  {#if status === "snoozed" && r.snoozedUntil}
    <p class="faint">Reminding you again on {shortDate(r.snoozedUntil)}.</p>
  {/if}

  <dl class="facts">
    <div><dt class="label">Repeats</dt><dd>{everyText(r.every)}</dd></div>
    <div>
      <dt class="label">Reminds you</dt>
      <dd>
        {r.remindDays === 1 ? "The day before" : `${r.remindDays} days before`}
        <span class="faint">· from {shortDate(remindFrom(r))}</span>
      </dd>
    </div>
    <div>
      <dt class="label">Kept in</dt>
      <dd>
        {#if kept && r.placeId}
          <a class="link" href={paths.items(r.placeId)}><Icon name="pin" size={13} />{kept}</a>
        {:else}
          <span class="faint">Not said</span>
        {/if}
      </dd>
    </div>
    {#if r.itemId && r.itemName}
      <div><dt class="label">For</dt><dd><a class="link" href={paths.item(r.itemId)}>{r.itemName}</a></dd></div>
    {/if}
  </dl>

  {#if r.note}<p class="note">{r.note}</p>{/if}

  <section class="files" aria-label="Files">
    <span class="label">Files</span>
    <FileList
      files={r.files}
      onopen={(file) => renewals.openFile(r, file)}
      onremove={(file) => renewals.removeFile(r, file)}
      onadd={() => renewals.addFiles(r)}
      canRemove={(file) => !file.onItem}
      adding={renewals.adding === r.id}
      addText={r.files.length ? "Add more" : "Add files"}
    />
    {#if r.fromItem && r.files.length}
      <p class="faint">From {r.itemName ?? "its item"}'s page. Ones you add go there too.</p>
    {:else if r.fromItem}
      <p class="faint">Like the receipt or the warranty card. They go on {r.itemName ?? "its item"}'s page too.</p>
    {:else if !r.files.length}
      <p class="faint">Like the policy, a scan of it, or the last receipt. They're copied into your library.</p>
    {/if}
  </section>

  {#if linked.length}
    <section class="files" aria-label="Papers">
      <span class="label">Papers</span>
      {#each linked as p (p.id)}
        <a class="link" href={paths.papers(p.id)}><Icon name="papers" size={14} />{p.title}</a>
      {/each}
    </section>
  {/if}

  <footer>
    {#if r.fromItem && r.itemId}
      <a class="btn" href={paths.edit(r.itemId)}>Change it on its item</a>
    {:else if deleting}
      <span class="ask">Delete {r.name}?</span>
      <button class="btn" onclick={() => (deleting = false)}>Keep it</button>
      <button class="btn danger" disabled={busy} onclick={remove}>Delete</button>
    {:else}
      <button class="btn" onclick={() => (renewals.form = { editing: r })}>Edit</button>
      <button class="btn" onclick={() => (deleting = true)}>Delete…</button>
    {/if}
  </footer>
</aside>

<style>
  .panel {
    position: sticky;
    top: 0;
    display: flex;
    flex-direction: column;
    gap: 16px;
    width: 360px;
    max-height: calc(100vh - 170px);
    padding: 20px;
    border-radius: var(--radius-l);
    background: var(--surface-2);
    overflow-y: auto;
  }

  header {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .close {
    margin-left: auto;
    width: 30px;
    height: 30px;
  }

  .state {
    padding: 2px 6px;
    border-radius: var(--radius-s);
    background: var(--surface-3);
    color: var(--muted);
    font-size: 11px;
    letter-spacing: var(--caps);
    text-transform: uppercase;
  }

  .state.overdue,
  .count.overdue {
    color: var(--danger);
  }

  .state.now,
  .count.now {
    color: var(--accent);
  }

  .state.renewed {
    color: var(--ok);
  }

  h2 {
    font-size: 22px;
    font-weight: 500;
    color: var(--text-strong);
    overflow-wrap: anywhere;
  }

  .when {
    display: flex;
    align-items: center;
    gap: 14px;
  }

  .count {
    font-size: 34px;
    line-height: 1;
    color: var(--text-strong);
    white-space: nowrap;
  }

  .count small {
    font-size: 13px;
    color: var(--muted);
  }

  .words {
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 14px;
  }

  .faint {
    font-size: 12px;
    color: var(--faint);
  }

  .buttons,
  footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .panel .btn:not(.primary):not(.danger) {
    background: var(--surface-3);
  }

  .panel .btn:not(.primary):not(.danger):hover:not(:disabled) {
    background: var(--surface-4);
  }

  .renew {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px;
    border-radius: var(--radius);
    background: var(--surface-1);
  }

  .renew label {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .renew input {
    height: 36px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--radius-s);
    background: var(--surface-3);
    font-size: 14px;
  }

  .facts {
    display: grid;
    gap: 2px;
    margin: 0;
    border-radius: var(--radius);
    overflow: hidden;
  }

  .facts div {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 10px 12px;
    background: var(--surface-1);
  }

  dd {
    margin: 0;
    font-size: 13px;
  }

  .link {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--accent);
  }

  .files {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .files :global(.file:not(.add-file)) {
    background: var(--surface-1);
  }

  .files :global(.add-file:first-child) {
    margin-left: -12px;
  }

  .note {
    font-size: 13px;
    line-height: 1.5;
    color: var(--muted);
    white-space: pre-line;
  }

  footer {
    margin-top: auto;
    padding-top: 4px;
  }

  .ask {
    flex-basis: 100%;
    font-size: 13px;
    color: var(--text-2);
  }
</style>
