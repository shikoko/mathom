<script lang="ts">
  // Settings > Vault: how it opens, when it locks, what never sees it, and
  // deleting it when every way in is lost. Changing how it opens needs it
  // open; this page is part of the vault, so it stays open here.
  import { api, errorMessage } from "../api";
  import { app } from "../app.svelte";
  import Icon from "../components/Icon.svelte";
  import { words } from "../platform";
  import { go, paths } from "../router.svelte";
  import RecoveryKey from "./RecoveryKey.svelte";
  import Unlock from "./Unlock.svelte";
  import { DEVICE_NAME, vault } from "./state.svelte";

  const LOCK_AFTER = [1, 5, 15, 30];

  const status = $derived(vault.status);
  const deviceName = $derived(status?.device ? DEVICE_NAME[status.device] : null);

  // Changing the passphrase.
  let changing = $state(false);
  let first = $state("");
  let again = $state("");
  let passError = $state("");
  let busy = $state(false);

  // A new recovery key, shown once.
  let renewing = $state(false);
  let recovery = $state<string | null>(null);
  let saved = $state(false);

  let deleting = $state(false);

  async function savePassphrase(event: SubmitEvent) {
    event.preventDefault();
    passError = "";
    if (first !== again) {
      passError = "The two don't match. Type it again.";
      return;
    }
    busy = true;
    try {
      await api.setVaultPassphrase(first);
      changing = false;
      first = again = "";
      app.toast("The new passphrase opens the vault now");
    } catch (e) {
      passError = errorMessage(e);
    } finally {
      busy = false;
    }
  }

  async function renew() {
    busy = true;
    try {
      recovery = await api.renewVaultRecoveryKey();
      renewing = false;
    } catch (e) {
      app.fail(e);
    } finally {
      busy = false;
    }
  }

  async function setDevice(on: boolean) {
    busy = true;
    try {
      vault.set(await api.setVaultDevice(on));
    } catch (e) {
      app.fail(e);
    } finally {
      busy = false;
    }
  }

  async function setSettings(changes: Partial<{ lockAfter: number; protectScreen: boolean }>) {
    if (!status) return;
    try {
      vault.set(await api.setVaultSettings({ ...status.settings, ...changes }));
    } catch (e) {
      app.fail(e);
    }
  }

  async function destroy() {
    try {
      await api.deleteVault();
      deleting = false;
      await vault.refresh();
      app.changed();
      app.toast("The vault is deleted");
    } catch (e) {
      app.fail(e);
    }
  }
</script>

{#if !status}
  <p class="lead">Looking for the vault…</p>
{:else if !status.setUp}
  <section aria-labelledby="vault-none">
    <h3 id="vault-none" class="label">Vault</h3>
    <div class="card pad">
      <p>
        There's no vault yet. It keeps things like passports, spare keys and cash out of Home, Items and search,
        encrypted on this computer.
      </p>
      <button class="btn primary" onclick={() => go(paths.vault())}><Icon name="lock" size={15} stroke={2} />Set up the vault</button>
    </div>
  </section>
{:else}
  <section aria-labelledby="vault-opens">
    <h3 id="vault-opens" class="label">How it opens</h3>
    {#if !status.open}
      <div class="card pad">
        <p>Open the vault to change how it opens.</p>
        <Unlock autofocus={false} card />
      </div>
    {:else}
      <div class="card rows">
        <div class="row">
          <span class="text">
            <span>Passphrase</span>
            <span class="hint">Opens it on any computer, with your recovery key as the spare.</span>
          </span>
          {#if !changing}<button class="btn" onclick={() => (changing = true)}>Change</button>{/if}
        </div>
        {#if changing}
          <form class="row form" onsubmit={savePassphrase}>
            <input type="password" bind:value={first} placeholder="New passphrase" aria-label="New passphrase" autocomplete="new-password" />
            <input type="password" bind:value={again} placeholder="Type it again" aria-label="New passphrase again" autocomplete="new-password" />
            <button type="button" class="btn" onclick={() => ((changing = false), (first = again = ""), (passError = ""))}>Cancel</button>
            <button class="btn primary" disabled={busy || !first || !again}>Save</button>
          </form>
          {#if passError}<p class="row error" role="alert">{passError}</p>{/if}
        {/if}
        <div class="row">
          <span class="text">
            <span>Recovery key</span>
            <span class="hint">Opens it when the passphrase is forgotten. A new one stops the old one working.</span>
          </span>
          {#if renewing}
            <button class="btn" onclick={() => (renewing = false)}>Keep the old one</button>
            <button class="btn primary" onclick={renew} disabled={busy}>Make a new one</button>
          {:else if !recovery}
            <button class="btn" onclick={() => (renewing = true)}>Make a new one…</button>
          {/if}
        </div>
        {#if recovery}
          <div class="row column">
            <RecoveryKey value={recovery} bind:saved />
            <button class="btn primary" disabled={!saved} onclick={() => ((recovery = null), (saved = false))}>Done</button>
          </div>
        {/if}
        {#if deviceName}
          <label class="row switch-row">
            <span class="text">
              <span>{deviceName}</span>
              <span class="hint">Your face, fingerprint or PIN instead of the passphrase, on this computer.</span>
            </span>
            <input
              type="checkbox"
              role="switch"
              class="switch"
              checked={status.slots.includes("device")}
              disabled={busy}
              onchange={(e) => void setDevice(e.currentTarget.checked)}
            />
          </label>
        {:else}
          <div class="row">
            <span class="text">
              <span>On this computer</span>
              <span class="hint">
                The vault opens with your passphrase.{words.deviceUnlock
                  ? ` To use your face, fingerprint or PIN, set up ${words.deviceUnlock} in ${words.systemSettings}.`
                  : ""}
              </span>
            </span>
          </div>
        {/if}
      </div>
    {/if}
  </section>

  <section aria-labelledby="vault-locks">
    <h3 id="vault-locks" class="label">Locking</h3>
    <div class="card rows">
      <div class="row">
        <span class="text">
          <span>Lock after</span>
          <span class="hint">Without using it. It also locks when you leave it, and when MATHOM closes.</span>
        </span>
        <div class="segmented" role="group" aria-label="Lock after">
          {#each LOCK_AFTER as minutes (minutes)}
            <button
              aria-pressed={status.settings.lockAfter === minutes}
              onclick={() => void setSettings({ lockAfter: minutes })}
            >
              {minutes} min
            </button>
          {/each}
        </div>
      </div>
      <label class="row switch-row">
        <span class="text">
          <span>Keep it out of screenshots</span>
          <span class="hint">
            {words.hidesFromScreenshots
              ? "While it's open, screenshots and screen sharing show MATHOM's window empty."
              : "This system doesn't let an app hide its window from screenshots, so it can't be turned on here."}
          </span>
        </span>
        <input
          type="checkbox"
          role="switch"
          class="switch"
          checked={words.hidesFromScreenshots && status.settings.protectScreen}
          disabled={!words.hidesFromScreenshots}
          onchange={(e) => void setSettings({ protectScreen: e.currentTarget.checked })}
        />
      </label>
    </div>
  </section>

  <section aria-labelledby="vault-never">
    <h3 id="vault-never" class="label">Never sees what's inside</h3>
    <div class="card rows">
      {#each [["Home, Items and search", "They leave out the vault, even while it's open."], ["The assistant", "It never scans or reads what's in the vault."], ["AI apps", "Apps reading the library over MCP can't see the vault."]] as [what, why] (what)}
        <div class="row">
          <span class="never"><Icon name="lock" size={14} stroke={2} /></span>
          <span class="text">
            <span>{what}</span>
            <span class="hint">{why}</span>
          </span>
        </div>
      {/each}
    </div>
  </section>

  <section aria-labelledby="vault-delete">
    <h3 id="vault-delete" class="label">Delete the vault</h3>
    <div class="card rows">
      <div class="row">
        <span class="text">
          <span>Lost your passphrase and recovery key?</span>
          <span class="hint">Nothing can open the vault without them. Deleting it removes everything inside, for good.</span>
        </span>
        {#if deleting}
          <button class="btn" onclick={() => (deleting = false)}>Keep it</button>
          <button class="btn danger strong" onclick={destroy}>Delete everything in it</button>
        {:else}
          <button class="btn danger" onclick={() => (deleting = true)}>Delete the vault…</button>
        {/if}
      </div>
    </div>
  </section>
{/if}

<style>
  section {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .lead {
    font-size: 14px;
    color: var(--muted);
  }

  .pad {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 14px;
    padding: 16px;
    font-size: 14px;
    color: var(--text-2);
  }

  .rows {
    display: flex;
    flex-direction: column;
    padding: 4px 0;
  }

  .rows > * + * {
    box-shadow: 0 -1px 0 var(--surface-1);
  }

  .row {
    display: flex;
    align-items: center;
    gap: 14px;
    min-height: 64px;
    padding: 12px 16px;
  }

  .row.column {
    flex-direction: column;
    align-items: stretch;
  }

  .row.column .btn {
    align-self: flex-start;
  }

  .text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 14px;
    color: var(--text);
  }

  .hint {
    font-size: 12px;
    color: var(--muted);
  }

  .row .btn {
    background: var(--surface-3);
  }

  .row .btn:hover:not(:disabled) {
    background: var(--surface-4);
  }

  .row .btn.primary {
    background: var(--accent);
  }

  .row .btn.primary:hover:not(:disabled) {
    background: var(--accent-hover);
  }

  .strong {
    font-weight: 600;
  }

  .form input {
    flex: 1;
    min-width: 0;
    height: 36px;
    padding: 0 12px;
    border: 0;
    border-radius: var(--radius);
    background: var(--surface-3);
    color: var(--text);
    font-size: 14px;
    outline: none;
  }

  .form input::placeholder {
    color: var(--faint);
  }

  .error {
    min-height: 0;
    font-size: 13px;
    color: var(--danger);
  }

  .never {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border-radius: var(--radius-s);
    background: var(--accent-floor);
    color: var(--accent);
  }

  /* On a card, the control sits a shade up from it. */
  .segmented {
    background: var(--surface-3);
  }

  .segmented button[aria-pressed="true"] {
    background: var(--surface-5);
  }

  .switch-row {
    cursor: pointer;
  }

  .switch {
    appearance: none;
    flex: none;
    position: relative;
    width: 40px;
    height: 22px;
    margin: 0;
    border-radius: var(--radius-s);
    background: var(--surface-4);
    cursor: pointer;
    transition: background 160ms ease;
  }

  .switch::after {
    content: "";
    position: absolute;
    top: 4px;
    left: 4px;
    width: 14px;
    height: 14px;
    border-radius: 2px;
    background: var(--muted);
    transition:
      transform 160ms ease,
      background 160ms ease;
  }

  .switch:checked {
    background: var(--accent-floor);
  }

  .switch:checked::after {
    transform: translateX(18px);
    background: var(--accent);
    box-shadow: 0 0 8px var(--accent);
  }

  .switch:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .switch:disabled {
    opacity: 0.5;
    cursor: default;
  }
</style>
