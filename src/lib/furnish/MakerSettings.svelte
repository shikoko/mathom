<script lang="ts">
  // The 3D maker, on the AI assistant's page in Settings: Tripo makes a 3D
  // model of a piece from a photo, to stand in a scanned room in place of
  // the one the scan has. The person's own key, checked by asking for the
  // account's credits (free), and kept like the assistant's.
  import { onMount } from "svelte";
  import { fade } from "svelte/transition";
  import { api, errorMessage, type KeyStore, type MakerSettings } from "../api";
  import { app } from "../app.svelte";
  import { words } from "../platform";
  import { TRIPO } from "./replace.svelte";

  let settings = $state<MakerSettings | null>(null);
  let credits = $state<number | null>(null);
  let typed = $state("");
  let busy = $state(false);
  let failed = $state<string | null>(null);
  let store = $state<KeyStore | null>(null);

  onMount(() => {
    api.maker().then((s) => {
      settings = s;
      if (s.key) api.makerCredits().then((n) => (credits = n), () => {});
    }, app.fail);
    api.keyStore().then((s) => (store = s), () => (store = "system"));
  });

  async function save() {
    const key = typed.trim();
    if (!key || busy) return;
    busy = true;
    failed = null;
    try {
      const check = await api.saveMakerKey(key);
      settings = check.settings;
      credits = check.credits;
      typed = "";
    } catch (error) {
      failed = errorMessage(error);
    } finally {
      busy = false;
    }
  }

  async function forget() {
    busy = true;
    try {
      settings = await api.forgetMakerKey();
      credits = null;
    } catch (error) {
      app.fail(error);
    } finally {
      busy = false;
    }
  }

  const link = (url: string) => api.openLink(url).catch(app.fail);
</script>

<div class="section-head maker-head">
  <h3 class="label">3D maker</h3>
</div>

<p class="lead">
  Replace a piece of furniture in a scanned room with a 3D model of the one you have now, made from the shop’s page or a
  photo of it. Tripo makes it, on your own account, and bills you for each one at
  <button class="link" onclick={() => link(TRIPO.prices)}>their prices</button>.
</p>

<div class="card rows">
  {#if settings?.key}
    <div class="row">
      <span class="led good" aria-hidden="true"></span>
      <span class="text">
        <span>Tripo</span>
        <span class="hint mono">{settings.key.hint}{credits != null ? ` · ${credits} credits left` : ""}</span>
      </span>
      <button class="btn" disabled={busy} onclick={forget}>Forget</button>
    </div>
  {:else if settings}
    <div class="row">
      <span class="text">
        <span>Tripo API key</span>
        <span class="hint">
          Get one at <button class="link" onclick={() => link(TRIPO.keys)}>developers.tripo3d.ai</button> under API Keys.
          {#if store === "file"}
            As {words.keyStore} isn't available, it's kept in a file in MATHOM's data folder that only you can read.
          {:else if store}
            It's kept in {words.keyStore}, not in your library.
          {/if}
        </span>
      </span>
      <input
        class="key-input"
        type="password"
        placeholder="Paste your key"
        autocomplete="off"
        spellcheck="false"
        aria-label="Tripo API key"
        bind:value={typed}
        onpaste={() => setTimeout(save)}
        onkeydown={(e) => e.key === "Enter" && save()}
      />
      <button class="btn" onclick={save} disabled={!typed.trim() || busy}>{busy ? "Checking…" : "Check"}</button>
    </div>
    {#if failed}
      <div class="row" in:fade={{ duration: 160 }}>
        <span class="led failed" aria-hidden="true"></span>
        <span class="text">
          <strong>That didn't work</strong>
          <span class="hint failed">{failed}</span>
        </span>
      </div>
    {/if}
  {/if}
</div>

<style>
  .maker-head {
    margin-top: 28px;
  }
</style>
