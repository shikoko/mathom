<script lang="ts">
  // Setting up backup: where it goes, the passphrase that locks it and the
  // recovery key for when that's forgotten, then what goes in and how often.
  // The first copy starts as it closes.
  import { onMount } from "svelte";
  import { api, errorMessage, type BackupEvery, type BackupSetUp, type KeyStore } from "../api";
  import { app } from "../app.svelte";
  import Icon from "../components/Icon.svelte";
  import { words } from "../platform";
  import "../settings/settings.css";
  import RecoveryKey from "../vault/RecoveryKey.svelte";
  import "./backup.css";
  import { backup } from "./state.svelte";
  import WherePicker from "./WherePicker.svelte";

  let { ondone, oncancel }: { ondone: () => void; oncancel: () => void } = $props();

  const STEPS = ["Where", "Lock it", "What and when"];
  let step = $state(0);
  let folder = $state<string | null>(backup.status?.folder ?? null);
  let passphrase = $state("");
  let again = $state("");
  let made = $state<BackupSetUp | null>(null);
  let saved = $state(false);
  let busy = $state(false);
  let error = $state("");
  let models = $state(backup.status?.models ?? true);
  let every = $state<BackupEvery>(backup.status?.every ?? "hour");

  const long = $derived([...passphrase].length >= 8);
  const canGo = $derived(step === 0 ? !!folder : step === 1 ? (made ? saved : long && again === passphrase) : true);

  async function next() {
    error = "";
    if (step === 1 && !made) {
      busy = true;
      try {
        made = await api.setUpBackup(folder!, passphrase);
      } catch (e) {
        error = errorMessage(e);
      } finally {
        busy = false;
      }
      return;
    }
    if (step < STEPS.length - 1) {
      step += 1;
      return;
    }
    busy = true;
    try {
      backup.status = await api.startBackup(every, models);
      backup.copies = [];
      ondone();
    } catch (e) {
      app.fail(e);
    } finally {
      busy = false;
    }
  }

  function back() {
    error = "";
    // Back to where: the next try makes the backup again, there.
    if (step === 1) (made = null), (saved = false);
    step -= 1;
  }

  /** Where the key would go, until it's been put there. */
  let wouldKeep = $state<KeyStore>("system");
  onMount(() => void api.keyStore().then((k) => (wouldKeep = k), () => {}));

  const keptIn = $derived((made?.keyStore ?? wouldKeep) === "file" ? "a file in MATHOM's data folder that only you can read" : words.keyStore);
</script>

<div class="setup">
  <ol class="backup-steps mono" aria-label="Steps">
    {#each STEPS as s, n (s)}
      <li class:now={n === step} class:done={n < step}>
        <span class="n">{n < step ? "✓" : `0${n + 1}`}</span>{s}
      </li>
    {/each}
  </ol>

  {#if step === 0}
    <section class="settings-section">
      <h3 class="label">Where should backups go?</h3>
      <WherePicker bind:folder />
      <p class="backup-plain">
        <Icon name="cloud" size={14} />
        Signing in to Google Drive, and S3 storage like Backblaze B2, come in a later version. Until then, Drive's own app
        on this computer works with its folder.
      </p>
    </section>
  {:else if step === 1}
    <section class="settings-section">
      <h3 class="label">Lock it</h3>
      <div class="card rows">
        <div class="row column">
          <span class="text">
            <span>A passphrase for your backups</span>
            <span class="hint">
              Copies are encrypted on this computer before they're written, so the folder only ever holds locked files.
              You'll need this, or the recovery key, to open them on another computer.
            </span>
          </span>
          <div class="pass">
            <input class="backup-input" type="password" placeholder="At least 8 characters" bind:value={passphrase} disabled={!!made} aria-label="Passphrase" />
            <input class="backup-input" type="password" placeholder="Once more" bind:value={again} disabled={!!made} aria-label="Passphrase again" />
          </div>
          {#if error}<p class="backup-error">{error}</p>{/if}
        </div>
        {#if made}
          <div class="row column">
            <span class="text">
              <span>Recovery key</span>
              <span class="hint">
                Opens your backups if the passphrase is forgotten. Keep it away from this computer: on paper, or in a
                password manager.
                {#if made.carriedOn}This folder already had a backup of your library: it carries on, and this key
                  replaces the one made before.{/if}
              </span>
            </span>
            <RecoveryKey value={made.recoveryKey} bind:saved />
          </div>
        {/if}
      </div>
      <p class="backup-plain">
        <Icon name="lock" size={14} />
        If both are lost, nobody can open the backups, not even MATHOM. This computer keeps the key in {keptIn}, so
        backups run without asking.
      </p>
    </section>
  {:else}
    <section class="settings-section">
      <h3 class="label">What goes in</h3>
      <div class="card rows">
        <div class="row">
          <span class="text"><span>Your library</span><span class="hint">Items, places, the house, renewals and settings</span></span>
          <span class="always mono">ALWAYS</span>
        </div>
        <div class="row">
          <span class="text"><span>Photos and files</span><span class="hint">Every item's photos, receipts and papers</span></span>
          <span class="always mono">ALWAYS</span>
        </div>
        <div class="row">
          <span class="text"><span>The vault</span><span class="hint">Goes in sealed, and opens with its own passphrase</span></span>
          <span class="always mono">ALWAYS</span>
        </div>
        <label class="row switch-row">
          <span class="text"><span>3D scans</span><span class="hint">Rooms and things you scanned. They can be big.</span></span>
          <input type="checkbox" role="switch" class="switch" bind:checked={models} />
        </label>
      </div>
      <p class="backup-plain">
        Not in it: AI keys, which stay in {words.keyStore}{words.deviceUnlock
          ? `, and ${words.deviceUnlock}, which is set up again on each computer`
          : ""}. The first copy holds everything; after that, only what's new is written.
      </p>
    </section>
    <section class="settings-section">
      <h3 class="label">When</h3>
      <div class="card rows">
        <div class="row">
          <span class="text"><span>Back up</span><span class="hint">While MATHOM is open.</span></span>
          <div class="segmented" role="group" aria-label="How often">
            <button aria-pressed={every === "hour"} onclick={() => (every = "hour")}>Every hour</button>
            <button aria-pressed={every === "day"} onclick={() => (every = "day")}>Every day</button>
            <button aria-pressed={every === "asked"} onclick={() => (every = "asked")}>When I say</button>
          </div>
        </div>
        <div class="row">
          <span class="text">
            <span>Copies kept</span>
            <span class="hint">All from the last day, then one a day for a week, one a week for a month, one a month for a year.</span>
          </span>
        </div>
      </div>
    </section>
  {/if}

  <div class="backup-nav">
    {#if step > 0}
      <button class="btn" onclick={back}>Back</button>
    {:else}
      <button class="btn" onclick={oncancel}>Cancel</button>
    {/if}
    <button class="btn primary" disabled={!canGo || busy} onclick={next}>
      {step === 1 && !made ? (busy ? "Locking…" : "Make the recovery key") : step === STEPS.length - 1 ? "Start the first backup" : "Next"}
    </button>
  </div>
</div>

<style>
  .setup {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .row.column {
    flex-direction: column;
    align-items: stretch;
  }

  .pass {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }

  .always {
    font-size: 10px;
    letter-spacing: 0.08em;
    color: var(--muted);
  }
</style>
