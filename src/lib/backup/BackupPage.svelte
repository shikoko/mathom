<script lang="ts">
  // Settings › Backup: set it up, then the copies, then how it's set: where,
  // the lock, what goes in and how often.
  import { onMount } from "svelte";
  import { api, errorMessage } from "../api";
  import { app } from "../app.svelte";
  import Icon from "../components/Icon.svelte";
  import { words } from "../platform";
  import "../settings/settings.css";
  import "./backup.css";
  import Copies from "./Copies.svelte";
  import SetupFlow from "./SetupFlow.svelte";
  import { vault } from "../vault/state.svelte";
  import { backup } from "./state.svelte";
  import { at } from "./words";

  let settingUp = $state(false);
  let changingPassphrase = $state(false);
  let passphrase = $state("");
  let again = $state("");
  let error = $state("");
  let turningOff = $state(false);

  const status = $derived(backup.status);

  onMount(() => {
    void backup.load().catch(app.fail);
  });

  function done() {
    settingUp = false;
    document.querySelector("main")?.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function savePassphrase() {
    error = "";
    try {
      await api.setBackupPassphrase(passphrase);
      changingPassphrase = false;
      passphrase = again = "";
      app.toast("Your backups open with the new passphrase now. The recovery key still works.");
    } catch (e) {
      error = errorMessage(e);
    }
  }

  async function turnOff() {
    turningOff = false;
    try {
      backup.status = await api.turnOffBackup();
      backup.copies = null;
      app.toast("Backup is off on this computer. The copies are still in the folder.");
    } catch (e) {
      app.fail(e);
    }
  }

  const keptIn = $derived(status?.keyStore === "file" ? "a file in MATHOM's data folder that only you can read" : words.keyStore);
</script>

{#if status?.restored}
  <section class="settings-section">
    <div class="card restored">
      <Icon name="history" size={20} />
      <span class="text">
        <strong>Put back the copy from {at(status.restored.made)}</strong>
        <span>
          {!status.restored.newComputer
            ? "The library it replaced is kept in MATHOM's data folder, in replaced, until the next time a copy is put back."
            : vault.setUp
              ? `Made on ${status.restored.computer}. The vault came back locked; open it with its own passphrase.`
              : `Made on ${status.restored.computer}.`}
        </span>
      </span>
      <button class="btn" onclick={() => (api.forgetRestored(), status && (status.restored = null))}>OK</button>
    </div>
  </section>
{/if}

{#if !status}
  <!-- Loading. -->
{:else if settingUp}
  <SetupFlow ondone={done} oncancel={() => (settingUp = false)} />
{:else if !status.on}
  <section class="settings-section">
    <div class="card intro">
      <Icon name="cloud" size={28} stroke={1.5} />
      <p>
        <strong>Nothing's backed up yet</strong>
        <span>
          Your library is only on this computer. If it's lost or breaks, the library goes with it. MATHOM can keep an
          encrypted copy of it in a cloud drive's folder or on a disk, and bring it back on a new computer.
        </span>
      </p>
      <div class="intro-buttons">
        <button class="btn primary" onclick={() => (settingUp = true)}>Set up backup</button>
        <button class="btn" onclick={() => (backup.restoreOpen = true)}>Restore from a backup…</button>
      </div>
    </div>
  </section>
{:else}
  <Copies />

  <section class="settings-section">
    <h3 class="label">How it's set</h3>
    <div class="card rows">
      <div class="row">
        <Icon name={status.service ? "cloud" : "folder"} size={18} />
        <span class="text">
          <span>{status.service ?? "A folder"}</span>
          <span class="hint mono path">{status.folder}</span>
        </span>
        <button class="btn" onclick={() => (settingUp = true)}>Change…</button>
      </div>
      <div class="row" class:column={changingPassphrase}>
        <Icon name="key" size={18} />
        <span class="text">
          <span>Locked with your passphrase</span>
          <span class="hint">Or the recovery key. This computer keeps the key in {keptIn}.</span>
        </span>
        {#if changingPassphrase}
          <div class="pass">
            <input class="backup-input" type="password" placeholder="New passphrase" bind:value={passphrase} aria-label="New passphrase" />
            <input class="backup-input" type="password" placeholder="Once more" bind:value={again} aria-label="New passphrase again" />
            <button class="btn" onclick={() => ((changingPassphrase = false), (error = ""))}>Cancel</button>
            <button class="btn primary" disabled={[...passphrase].length < 8 || again !== passphrase} onclick={savePassphrase}>Save</button>
          </div>
          {#if error}<p class="backup-error">{error}</p>{/if}
        {:else}
          <button class="btn" onclick={() => (changingPassphrase = true)}>Change passphrase…</button>
        {/if}
      </div>
      <label class="row switch-row">
        <Icon name="file" size={18} />
        <span class="text">
          <span>3D scans go in too</span>
          <span class="hint">
            The library, photos, files and the vault (sealed) always do. Not your AI keys{words.deviceUnlock ? ` or ${words.deviceUnlock}` : ""}.
          </span>
        </span>
        <input type="checkbox" role="switch" class="switch" checked={status.models} onchange={(e) => backup.change({ models: e.currentTarget.checked })} />
      </label>
      <div class="row">
        <Icon name="sync" size={18} />
        <span class="text"><span>Back up</span><span class="hint">While MATHOM is open.</span></span>
        <div class="segmented" role="group" aria-label="How often">
          <button aria-pressed={status.every === "hour"} onclick={() => backup.change({ every: "hour" })}>Every hour</button>
          <button aria-pressed={status.every === "day"} onclick={() => backup.change({ every: "day" })}>Every day</button>
          <button aria-pressed={status.every === "asked"} onclick={() => backup.change({ every: "asked" })}>When I say</button>
        </div>
      </div>
      <div class="row">
        <Icon name="computer" size={18} />
        <span class="text">
          <span>On a new computer</span>
          <span class="hint">Install MATHOM there, pick "Restore from a backup", and open it with your passphrase.</span>
        </span>
      </div>
      <div class="row">
        <span class="text">
          <span>Turn backup off</span>
          <span class="hint">This computer stops making copies and forgets the key. The copies stay in the folder.</span>
        </span>
        {#if turningOff}
          <button class="btn" onclick={() => (turningOff = false)}>Keep it on</button>
          <button class="btn danger" onclick={turnOff}>Turn off</button>
        {:else}
          <button class="btn" onclick={() => (turningOff = true)}>Turn off…</button>
        {/if}
      </div>
    </div>
  </section>
{/if}

<style>
  .intro {
    display: flex;
    align-items: center;
    gap: 18px;
    padding: 20px;
    color: var(--accent);
  }

  .intro p {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 13px;
    line-height: 1.5;
    color: var(--muted);
  }

  .intro strong,
  .restored strong {
    font-size: 15px;
    font-weight: 500;
    color: var(--text-strong);
  }

  .intro-buttons {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .restored {
    display: flex;
    align-items: center;
    gap: 16px;
    padding: 16px 18px;
    color: var(--ok);
  }

  .row :global(svg) {
    flex: none;
    color: var(--muted);
  }

  .row.column {
    flex-wrap: wrap;
  }

  .pass {
    display: grid;
    grid-template-columns: 1fr 1fr auto auto;
    gap: 8px;
    width: 100%;
  }

  .path {
    overflow-wrap: anywhere;
  }
</style>
