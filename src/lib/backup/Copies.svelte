<script lang="ts">
  // Backup once it's set up: when the last copy was made, on an LED strip
  // of the last 60 days, the copies kept and putting one back. Another
  // computer backing up the same library to the same folder is caught and
  // asked about.
  import { api, type Copy } from "../api";
  import { app } from "../app.svelte";
  import Icon from "../components/Icon.svelte";
  import "../settings/settings.css";
  import { backup } from "./state.svelte";
  import { at, backedUp, changes, clock, when } from "./words";
  import Tape from "./Tape.svelte";

  const status = $derived(backup.status!);
  const run = $derived(status.progress);
  let asking = $state<string | null>(null);
  let putting = $state<string | null>(null);
  let showAll = $state(false);

  const KEPT = { latest: "LATEST", recent: "HOUR", day: "DAY", week: "WEEK", month: "MONTH" } as const;
  const shown = $derived(showAll ? (backup.copies ?? []) : (backup.copies ?? []).slice(0, 8));

  function next() {
    if (status.every === "asked") return "WHEN YOU SAY";
    if (!status.next) return "";
    const at = new Date(status.next);
    return at.getTime() <= Date.now() ? "DUE NOW" : `NEXT AT ${clock(status.next)}`;
  }

  async function putBack(c: Copy) {
    asking = null;
    putting = c.id;
    try {
      await api.putBackCopy(c.id);
    } catch (error) {
      putting = null;
      app.fail(error);
    }
  }

  async function hereInstead() {
    try {
      backup.status = await api.backUpHereInstead();
    } catch (error) {
      app.fail(error);
    }
  }

  /** The computer that took over, told apart from this one if they share a name. */
  const sameName = $derived(status.otherWriter?.name === status.computer);
  const other = $derived(sameName ? `the other ${status.computer}` : (status.otherWriter?.name ?? ""));
  const Other = $derived(sameName ? `The other ${status.computer}` : other);

  /** The other computer carries on: this one stops backing up. */
  async function leaveIt() {
    try {
      backup.status = await api.turnOffBackup();
      app.toast(`Backups carry on from ${other}. This computer stopped backing up.`);
    } catch (error) {
      app.fail(error);
    }
  }

  const done = $derived(run && run.of ? run.done / run.of : null);
  const where = $derived(status.service ?? "Folder");
</script>

<section class="settings-section">
  <div class="card hero">
    <div class="status">
      <div class="big">
        {#if run}
          <span class="led busy" aria-hidden="true"></span>
          <span>Backing up</span>
          <span class="mono small">{run.sent} {run.sent === 1 ? "FILE" : "FILES"} WRITTEN · {run.file || "LIBRARY"}</span>
        {:else if status.otherWriter || status.error}
          <span class="led news" aria-hidden="true"></span>
          <span>{status.lastOk ? `Last ${backedUp(status.lastOk).toLowerCase()}` : "Not backed up yet"}</span>
          <span class="mono small">{status.otherWriter ? "PAUSED" : "DIDN'T GO"}</span>
        {:else}
          <span class="led on" aria-hidden="true"></span>
          <span>{status.lastOk ? backedUp(status.lastOk) : "Waiting for the first copy"}</span>
          <span class="mono small">{next()}</span>
        {/if}
      </div>
      {#if run}
        <button class="btn" onclick={() => api.stopBackup()}>Stop</button>
      {:else}
        <button class="btn" disabled={!!status.otherWriter} onclick={() => backup.backUpNow()}>
          <Icon name="sync" size={15} stroke={2} />Back up now
        </button>
      {/if}
    </div>
    <Tape copies={backup.copies ?? []} running={run ? (done ?? 0) : null} />
    <p class="to mono"><Icon name="lock" size={12} stroke={2} />ENCRYPTED · {where.toUpperCase()} · {status.folder}</p>
  </div>
</section>

{#if status.otherWriter}
  <section class="settings-section">
    <div class="card notice">
      <span class="text">
        <span class="flag mono"><span class="led news" aria-hidden="true"></span>TWO COMPUTERS</span>
        <strong>{Other} backs up this library here</strong>
        <span>
          Since {at(status.otherWriter.since)}, {other} has been making copies of the same library in
          this folder, so this computer stopped, to keep the two from mixing. Copies only go one way: pick which computer
          carries on. The other one's copies stay, and can still be put back.
        </span>
      </span>
      <div class="choices">
        <button class="btn primary" onclick={hereInstead}>This one</button>
        <button class="btn" onclick={leaveIt}>{Other}</button>
      </div>
    </div>
  </section>
{:else if status.error && !run}
  <section class="settings-section">
    <div class="card notice">
      <span class="text">
        <span class="flag mono"><span class="led news" aria-hidden="true"></span>THE LAST BACKUP DIDN'T GO</span>
        <span>{status.error}</span>
      </span>
    </div>
  </section>
{/if}

{#if backup.copies?.length}
  <section class="settings-section">
    <h3 class="label">Copies</h3>
    <div class="card rows">
      {#each shown as c (c.id)}
        <div class="row copy" class:asking={asking === c.id || putting === c.id}>
          <span class="kept mono {c.kept}">{c.kept ? KEPT[c.kept] : ""}</span>
          <span class="text">
            <span>{when(c.made)}{c.mine ? "" : ` · from ${c.computer}`}</span>
            <span class="hint">{changes(c)}</span>
          </span>
          {#if putting === c.id}
            <div class="confirm">
              <span class="ask">
                {backup.bringing ? `Opening it… ${Math.round((backup.bringing.done / Math.max(1, backup.bringing.of)) * 100)}%` : "Backing up today's library first…"}
              </span>
            </div>
          {:else if asking === c.id}
            <div class="confirm">
              <span class="ask">Put your library back to this? MATHOM restarts, and today's is kept as a copy first.</span>
              <button class="btn" onclick={() => (asking = null)}>Cancel</button>
              <button class="btn primary" onclick={() => putBack(c)}>Put it back</button>
            </div>
          {:else}
            <button class="btn quiet" disabled={!!putting || !!run} onclick={() => (asking = c.id)}>
              <Icon name="history" size={15} />Put back…
            </button>
          {/if}
        </div>
      {/each}
      {#if !showAll && backup.copies.length > shown.length}
        <button class="row more" onclick={() => (showAll = true)}>Show all {backup.copies.length} copies</button>
      {/if}
    </div>
  </section>
{/if}

<style>
  .hero {
    display: flex;
    flex-direction: column;
    gap: 18px;
    padding: 20px;
  }

  .status {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 16px;
  }

  .status .btn {
    background: var(--surface-3);
  }

  .big {
    display: grid;
    grid-template-columns: auto 1fr;
    align-items: center;
    column-gap: 10px;
    row-gap: 4px;
    font-size: 20px;
    font-weight: 500;
    color: var(--text-strong);
  }

  .small {
    grid-column: 2;
    font-size: 11px;
    font-weight: 400;
    letter-spacing: 0.06em;
    color: var(--muted);
    overflow-wrap: anywhere;
  }

  .led {
    width: 10px;
    height: 10px;
  }

  .led.on {
    background: var(--ok);
    box-shadow: 0 0 10px var(--ok);
  }

  .led.busy {
    background: var(--accent);
    box-shadow: 0 0 10px var(--accent);
    animation: blink 0.7s steps(2) infinite;
  }

  .led.news {
    background: var(--notice);
    box-shadow: 0 0 8px var(--notice);
  }

  @keyframes blink {
    50% {
      opacity: 0.25;
    }
  }

  .to {
    display: flex;
    gap: 8px;
    align-items: center;
    font-size: 10px;
    letter-spacing: 0.06em;
    color: var(--muted);
    overflow-wrap: anywhere;
  }

  .notice {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 16px 18px;
  }

  .flag {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 10px;
    letter-spacing: 0.1em;
    color: var(--notice);
  }

  .flag .led {
    width: 8px;
    height: 8px;
  }

  .notice .text {
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 13px;
    line-height: 1.5;
    color: var(--muted);
  }

  .notice strong {
    font-size: 14px;
    font-weight: 500;
    color: var(--text-strong);
  }

  .choices {
    display: flex;
    gap: 8px;
  }

  .choices .btn:not(.primary) {
    background: var(--surface-3);
  }

  .copy {
    min-height: 56px;
  }

  .kept {
    flex: none;
    width: 52px;
    font-size: 10px;
    letter-spacing: 0.08em;
    color: var(--muted);
  }

  .kept.latest,
  .kept.recent,
  .kept.day {
    color: var(--accent);
  }

  .copy.asking {
    flex-wrap: wrap;
    row-gap: 10px;
    padding-bottom: 14px;
  }

  .confirm {
    flex-basis: 100%;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
  }

  .ask {
    flex: 1;
    padding-left: 64px;
    font-size: 13px;
    color: var(--text);
  }

  .btn.quiet {
    background: transparent !important;
    color: var(--muted);
    opacity: 0;
  }

  .copy:hover .btn.quiet,
  .btn.quiet:focus-visible {
    opacity: 1;
  }

  .row.more {
    justify-content: center;
    border: none;
    background: none;
    font-size: 13px;
    color: var(--accent);
  }
</style>
