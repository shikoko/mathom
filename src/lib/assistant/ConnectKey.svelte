<script lang="ts">
  // Bringing your own key: pick a provider, paste a key, and MATHOM checks it
  // by listing the provider's models, which is free. Then pick a model.
  import { onMount, untrack } from "svelte";
  import { fade } from "svelte/transition";
  import { api, errorMessage, type KeyStore, type ProviderId } from "../api";
  import { app } from "../app.svelte";
  import { words } from "../platform";
  import { PROVIDERS, provider as info, startingModel, usable } from "./catalogue";

  let {
    provider = $bindable("anthropic"),
    key = $bindable(""),
    model = $bindable(null),
    choose = true,
  }: {
    provider?: ProviderId;
    /** The key once it works; empty until then. */
    key?: string;
    /** The model picked once the key works. */
    model?: string | null;
    /** Offer the other providers too. */
    choose?: boolean;
  } = $props();

  let typed = $state("");
  let checking = $state(false);
  let available = $state<string[] | null>(null);
  let failed = $state<string | null>(null);
  /** Where the key will be kept, once the app has looked. */
  let store = $state<KeyStore | null>(null);

  onMount(() => {
    api.keyStore().then((s) => (store = s), () => (store = "system"));
  });

  const here = $derived(info(provider));
  const models = $derived(available ? usable(here, available) : []);
  const clouds = PROVIDERS.filter((p) => p.runs === "cloud");

  // Another provider starts over.
  $effect(() => {
    void provider;
    untrack(() => {
      typed = "";
      key = "";
      model = null;
      available = null;
      failed = null;
    });
  });

  async function check() {
    const value = typed.trim();
    if (!value || checking) return;
    checking = true;
    failed = null;
    available = null;
    key = "";
    model = null;
    try {
      const ids = await api.checkKey(provider, value);
      available = ids;
      key = value;
      model = startingModel(here, ids);
    } catch (error) {
      failed = errorMessage(error);
    } finally {
      checking = false;
    }
  }

  /** A pasted key is checked straight away. */
  function pasted() {
    setTimeout(check);
  }
</script>

{#if choose}
  <div class="segmented pick" role="group" aria-label="Provider">
    {#each clouds as p (p.id)}
      <button aria-pressed={provider === p.id} onclick={() => (provider = p.id)}>
        {p.name}
      </button>
    {/each}
  </div>
{/if}

<div class="card rows">
  <div class="row">
    <span class="text">
      <span>{here.maker} API key</span>
      <span class="hint">
        Get one at
        <button class="link" onclick={() => api.openLink(here.keyUrl!).catch(app.fail)}>{here.keySite}</button>
        under API keys.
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
      aria-label="{here.maker} API key"
      bind:value={typed}
      onpaste={pasted}
      onkeydown={(e) => e.key === "Enter" && check()}
    />
    <button class="btn" onclick={check} disabled={!typed.trim() || checking}>Check</button>
  </div>

  {#if checking || available || failed}
    <div class="row" in:fade={{ duration: 160 }}>
      <span class="led" class:good={!!available} class:failed={!!failed} aria-hidden="true"></span>
      <span class="text">
        <strong>{checking ? "Checking the key…" : available ? "The key works" : "That didn't work"}</strong>
        <span class="hint" class:failed={!!failed}>
          {failed ?? "Checking a key is free. Nothing is spent until you scan something."}
        </span>
      </span>
    </div>
  {/if}

  {#if available}
    <div class="row" in:fade={{ duration: 160 }}>
      <span class="text">
        <span>Model</span>
        <span class="hint">{models.find((m) => m.id === model)?.note || `${here.maker} bills you for each photo you scan.`}</span>
      </span>
      <div class="models segmented">
        {#each models as m (m.id)}
          <button aria-pressed={model === m.id} onclick={() => (model = m.id)}>{m.name}</button>
        {/each}
      </div>
    </div>
  {/if}
</div>

<style>
  .pick {
    align-self: flex-start;
  }
</style>
