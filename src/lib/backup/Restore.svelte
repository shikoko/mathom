<script lang="ts">
  // Restoring from a backup, from the first-run screen or Settings: find
  // the backup in a folder, unlock it with the passphrase or the recovery
  // key, pick a copy, and bring it back. MATHOM restarts with it, and
  // backups carry on from this computer.
  import { onMount } from "svelte";
  import { fade, fly } from "svelte/transition";
  import { api, errorMessage, type Copy, type FoundBackup } from "../api";
  import { app } from "../app.svelte";
  import Icon from "../components/Icon.svelte";
  import { plural } from "../format";
  import { words } from "../platform";
  import "../settings/settings.css";
  import "./backup.css";
  import { backup } from "./state.svelte";
  import { at, changes, held, madeOn, size, when } from "./words";
  import WherePicker from "./WherePicker.svelte";

  const STEPS = ["Where", "Unlock", "Which copy", "Bring it back"];
  let step = $state(0);
  let folder = $state<string | null>(null);
  let found = $state<FoundBackup[]>([]);
  let picked = $state<FoundBackup | null>(null);
  let typed = $state("");
  let recovery = $state(false);
  let copies = $state<Copy[]>([]);
  let copy = $state<string | null>(null);
  let busy = $state(false);
  let error = $state("");

  onMount(() => app.offerClose("Close restore", close));

  function close() {
    if (step < 3) backup.restoreOpen = false;
  }

  async function attempt(work: () => Promise<void>) {
    busy = true;
    error = "";
    try {
      await work();
    } catch (e) {
      error = errorMessage(e);
    } finally {
      busy = false;
    }
  }

  const look = () =>
    attempt(async () => {
      found = await api.findBackups(folder!);
      picked = found[0];
      step = 1;
    });

  const unlock = () =>
    attempt(async () => {
      copies = await api.openBackup(picked!.dir, recovery ? { recoveryKey: typed } : { passphrase: typed });
      copy = copies[0]?.id ?? null;
      step = 2;
    });

  const bringBack = () =>
    attempt(async () => {
      step = 3;
      backup.bringing = null;
      try {
        await api.restoreBackup(copy!);
      } catch (e) {
        step = 2;
        throw e;
      }
    });

  const chosen = $derived(copies.find((c) => c.id === copy) ?? null);
  const progress = $derived(backup.bringing && backup.bringing.of ? backup.bringing.done / backup.bringing.of : 0);
</script>

<div class="restore" transition:fade={{ duration: 150 }}>
  <div class="column">
    <header>
      <p class="label">From a backup</p>
      <h1>Restore your library</h1>
      <ol class="backup-steps mono">
        {#each STEPS as s, n (s)}
          <li class:now={n === step} class:done={n < step}>
            <span class="n">{n < step ? "✓" : `0${n + 1}`}</span>{s}
          </li>
        {/each}
      </ol>
    </header>

    {#key step}
      <div class="body" in:fly={{ y: 8, duration: 220 }}>
        {#if step === 0}
          <section class="settings-section">
            <h3 class="label">Which folder did you back it up to?</h3>
            <WherePicker bind:folder restoring />
            <p class="backup-plain">
              <Icon name="cloud" size={14} />
              If it's in a cloud drive, install its app here and let it download the MATHOM folder first.
            </p>
            {#if error}<p class="backup-error">{error}</p>{/if}
          </section>
          <div class="backup-nav">
            <button class="btn" onclick={close}>Cancel</button>
            <button class="btn primary" disabled={!folder || busy} onclick={look}>{busy ? "Looking…" : "Look for it"}</button>
          </div>
        {:else if step === 1}
          <section class="settings-section">
            <h3 class="label">{found.length > 1 ? "Found these backups" : "Found your backup"}</h3>
            <div class="card rows" role="radiogroup" aria-label="Backup">
              {#each found as f (f.dir)}
                <button class="row lib" role="radio" aria-checked={picked?.dir === f.dir} onclick={() => (picked = f)}>
                  <span class="glyph"><Icon name="home" size={20} stroke={1.5} /></span>
                  <span class="text">
                    <span>{f.newest ? `Last copy ${at(f.newest)}` : "No copies yet"}</span>
                    <span class="hint">
                      {plural(f.copies, "copy", "copies")} kept{f.computers.length ? `, made on ${madeOn(f.computers)}` : ""}
                    </span>
                  </span>
                </button>
              {/each}
            </div>
          </section>
          <section class="settings-section">
            <h3 class="label">Unlock it</h3>
            <div class="card unlock">
              <Icon name="lock" size={22} stroke={1.5} />
              <form class="text" onsubmit={(e) => (e.preventDefault(), unlock())}>
                <span>{recovery ? "Your recovery key" : "Your backup passphrase"}</span>
                <span class="hint">
                  {recovery
                    ? "The 8 groups of letters and numbers you saved when you set up backup."
                    : "The one you picked when you set up backup. It's not your vault's."}
                </span>
                <input
                  class="backup-input"
                  class:mono={recovery}
                  type={recovery ? "text" : "password"}
                  placeholder={recovery ? "Recovery key, like 7KQ2-M9XA-…" : "Passphrase"}
                  aria-label={recovery ? "Recovery key" : "Passphrase"}
                  bind:value={typed}
                />
                <button type="button" class="link" onclick={() => ((recovery = !recovery), (typed = ""), (error = ""))}>
                  {recovery ? "Use the passphrase instead" : "Forgot it? Use the recovery key"}
                </button>
                {#if error}<p class="backup-error">{error}</p>{/if}
              </form>
            </div>
          </section>
          <div class="backup-nav">
            <button class="btn" onclick={() => ((step = 0), (error = ""))}>Back</button>
            <button class="btn primary" disabled={!typed.trim() || busy} onclick={unlock}>{busy ? "Unlocking…" : "Unlock"}</button>
          </div>
        {:else if step === 2}
          <section class="settings-section">
            <h3 class="label">Which copy?</h3>
            <div class="card rows copies" role="radiogroup" aria-label="Copy">
              {#each copies as c, n (c.id)}
                <button class="row" role="radio" aria-checked={copy === c.id} onclick={() => (copy = c.id)}>
                  <span class="dot" aria-hidden="true"></span>
                  <span class="text">
                    <span>{when(c.made)}{n === 0 ? " · the newest" : ""}</span>
                    <span class="hint">
                      {c.changes.first ? changes(c) : `${held(c)} · ${changes(c)}`}
                    </span>
                  </span>
                  <span class="mono size">{size(c.bytes)}</span>
                </button>
              {/each}
            </div>
            <p class="backup-plain">
              <Icon name="computer" size={14} />
              This computer's library becomes that copy, and MATHOM restarts. Backups then carry on from here; if
              {chosen?.computer ?? "the other computer"} still backs up to this folder, it's asked which one carries on.
            </p>
            {#if error}<p class="backup-error">{error}</p>{/if}
          </section>
          <div class="backup-nav">
            <button class="btn" onclick={() => ((step = 1), (error = ""))}>Back</button>
            <button class="btn primary" disabled={!copy || busy} onclick={bringBack}>Bring it back</button>
          </div>
        {:else}
          <section class="settings-section">
            <h3 class="label">Bringing it back</h3>
            <div class="card bringing">
              <span class="bar" aria-hidden="true">
                {#each Array(48) as _, d (d)}<i class:lit={d < Math.round(progress * 48)}></i>{/each}
              </span>
              <span class="mono small">
                {backup.bringing ? `${size(backup.bringing.done)} OF ${size(backup.bringing.of)} · ${backup.bringing.file || "LIBRARY"}` : "OPENING"}
              </span>
            </div>
            <div class="after">
              <p><Icon name="lock" size={14} />The vault comes back locked. Open it with its own passphrase.</p>
              {#if words.deviceUnlock}
                <p><Icon name="key" size={14} />{words.deviceUnlock} is set up on each computer: turn it on again in Settings › Vault.</p>
              {/if}
              <p><Icon name="settings" size={14} />The AI assistant needs its key again: keys stay in {words.keyStore} on each computer.</p>
            </div>
          </section>
        {/if}
      </div>
    {/key}
  </div>
</div>

<style>
  .restore {
    position: fixed;
    inset: 72px 0 0;
    z-index: 20;
    overflow-y: auto;
    background: var(--bg);
  }

  .column {
    display: flex;
    flex-direction: column;
    gap: 26px;
    width: min(760px, 100% - 48px);
    margin: 24px auto 60px;
  }

  header {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  h1 {
    margin-bottom: 10px;
    font-size: 30px;
    font-weight: 600;
    letter-spacing: -0.02em;
  }

  .body {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  button.row {
    border: none;
    background: none;
    text-align: left;
    color: var(--text);
  }

  button.row:hover,
  button.row[aria-checked="true"] {
    background: var(--surface-3);
  }

  .glyph {
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    border-radius: var(--radius);
    background: var(--surface-3);
    color: var(--accent);
  }

  .lib[aria-checked="true"] .glyph {
    background: var(--surface-4);
  }

  .dot {
    flex: none;
    width: 10px;
    height: 10px;
    border-radius: 2px;
    box-shadow: inset 0 0 0 1.5px var(--surface-5);
  }

  [aria-checked="true"] .dot {
    background: var(--accent);
    box-shadow: 0 0 8px var(--accent);
  }

  .copies {
    max-height: 380px;
    overflow-y: auto;
  }

  .size,
  .small {
    font-size: 11px;
    color: var(--muted);
  }

  .unlock {
    display: flex;
    gap: 16px;
    padding: 18px;
    color: var(--accent);
  }

  .unlock .text {
    display: flex;
    flex-direction: column;
    flex: 1;
    gap: 6px;
    color: var(--text);
  }

  .unlock input {
    margin-top: 8px;
  }

  .link {
    align-self: flex-start;
    padding: 0;
    border: none;
    background: none;
    font-size: 12px;
    color: var(--accent);
  }

  .bringing {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 18px;
  }

  .bar {
    display: grid;
    grid-template-columns: repeat(48, 1fr);
    gap: 3px;
  }

  .bar i {
    height: 12px;
    background: var(--surface-3);
  }

  .bar i.lit {
    background: var(--accent);
    box-shadow: 0 0 5px color-mix(in srgb, var(--accent) 60%, transparent);
  }

  .after {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .after p {
    display: flex;
    gap: 10px;
    align-items: center;
    font-size: 13px;
    color: var(--text);
  }

  .after :global(svg) {
    color: var(--muted);
  }
</style>
