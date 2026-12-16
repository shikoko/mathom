<script lang="ts">
  // The assistant once it's set up: where it runs (as cards, like the theme
  // cards), its key or Ollama, the model, whether it's connected, and what it
  // sees. Right after turning on, it says what to do next and grows in.
  import { onDestroy, onMount } from "svelte";
  import { fly } from "svelte/transition";
  import { api, errorMessage, type AssistantSettings, type OllamaStatus, type ProviderId } from "../api";
  import { app } from "../app.svelte";
  import { words } from "../platform";
  import { assistant } from "./assistant.svelte";
  import { PROVIDERS, gigabytes, modelName, provider as info } from "./catalogue";
  import ConnectKey from "./ConnectKey.svelte";
  import ConnectOllama from "./ConnectOllama.svelte";

  let { settings }: { settings: AssistantSettings } = $props();

  // svelte-ignore state_referenced_locally
  const fresh = assistant.fresh;
  onDestroy(() => (assistant.fresh = false));
  const grow = (delay: number) => ({ y: 10, duration: fresh ? 340 : 0, delay: fresh ? delay : 0 });

  const current = $derived(info(settings.provider!));
  const cloud = $derived(current.runs === "cloud");
  const key = $derived(settings.provider ? settings.keys[settings.provider] : undefined);

  let busy = $state(false);
  async function save(change: Promise<AssistantSettings>, thenTest = true) {
    busy = true;
    try {
      assistant.set(await change);
      if (thenTest) void test();
      return true;
    } catch (error) {
      app.fail(error);
      return false;
    } finally {
      busy = false;
    }
  }

  // Whether it can reach its model, checked for free as the page opens.
  let testing = $state(false);
  let result = $state<{ good: boolean; text: string } | null>(null);
  async function test() {
    testing = true;
    try {
      const t = await api.testAssistant();
      result = { good: true, text: `${modelName(settings.provider, t.model)} answered in ${(t.millis / 1000).toFixed(1)} s` };
    } catch (error) {
      result = { good: false, text: errorMessage(error) };
    } finally {
      testing = false;
    }
  }

  let ollama = $state<OllamaStatus | null>(null);
  async function lookForOllama() {
    ollama = await api.ollamaStatus().catch(() => null);
  }
  const seeing = $derived.by(() => {
    const models = (ollama?.models ?? []).filter((m) => m.vision);
    if (settings.model && settings.provider === "ollama" && !models.some((m) => m.name === settings.model)) {
      models.unshift({ name: settings.model, size: 0, vision: true });
    }
    return models;
  });

  onMount(() => {
    if (settings.provider === "ollama") void lookForOllama();
    if (settings.on) void test();
  });

  // Moving to another provider: straight away when its key is saved, or
  // after connecting it below the cards.
  let moving = $state<ProviderId | null>(null);
  let movingKey = $state("");
  let movingModel = $state<string | null>(null);

  function pick(id: ProviderId) {
    if (id === settings.provider) {
      moving = null;
    } else if (id !== "ollama" && settings.keys[id]) {
      moving = null;
      void save(api.turnOnAssistant(id, info(id).recommended, null));
    } else {
      movingKey = "";
      movingModel = null;
      moving = id;
    }
  }

  async function move() {
    if (!moving || !movingModel) return;
    const id = moving;
    if (await save(api.turnOnAssistant(id, movingModel, id === "ollama" ? null : movingKey))) {
      moving = null;
      if (id === "ollama") void lookForOllama();
    }
  }

  // A new key for the provider in use.
  let replacing = $state(false);
  let newKey = $state("");
  let newModel = $state<string | null>(null);
  async function replace() {
    if (await save(api.turnOnAssistant(settings.provider!, newModel ?? settings.model!, newKey))) replacing = false;
  }
</script>

<div class="section-head">
  <h3 id="assistant-on" class="label">Assistant</h3>
  <label class="head-switch">
    <span>{settings.on ? "On" : "Off"}</span>
    <input
      type="checkbox"
      role="switch"
      class="switch"
      checked={settings.on}
      disabled={busy}
      onchange={(e) => void save(api.setAssistant({ on: e.currentTarget.checked }), e.currentTarget.checked)}
    />
  </label>
</div>

{#if fresh && settings.on}
  <div class="fresh" in:fly={{ y: -6, duration: 300 }}>
    <span class="led lit" aria-hidden="true"></span>
    <span class="text">
      <strong>The assistant is on</strong>
      <span>Drop a photo of your things or a receipt anywhere in MATHOM to scan it. What it finds waits in the Inbox for you.</span>
    </span>
  </div>
{:else if !settings.on}
  <p class="lead">The assistant is off, so nothing is sent anywhere. Turn it on to scan photos and receipts, and to have it read your papers.</p>
{/if}

<div class="providers" role="group" aria-labelledby="assistant-on">
  {#each PROVIDERS as p, i (p.id)}
    <button class="provider" aria-pressed={settings.provider === p.id} disabled={busy} onclick={() => pick(p.id)} in:fly={grow(120 + i * 70)}>
      <span class="swatch mono" aria-hidden="true">
        <span class="node"><i class="lit"></i>{words.computer.toUpperCase()}</span>
        {#if p.runs === "cloud"}
          <span class="wire"></span>
          <span class="node far">{p.maker.toUpperCase()}<i></i></span>
        {:else}
          <span class="stays">STAYS HERE</span>
        {/if}
      </span>
      <span class="name">
        {p.name}
        {#if settings.provider === p.id}<span class="mark" aria-hidden="true"></span>{/if}
      </span>
      <span class="note">
        {p.runs === "here" ? "Ollama · Private and free" : settings.keys[p.id] ? `${p.maker} · Key saved` : `${p.maker} · Your API key`}
      </span>
    </button>
  {/each}
</div>

{#if moving}
  {@const target = info(moving)}
  <div class="moving" in:fly={{ y: 8, duration: 220 }}>
    <p class="lead">
      {moving === "ollama" ? "To run it on this computer, MATHOM needs Ollama and a model that can see photos." : `To use ${target.name}, paste a key from ${target.maker}.`}
    </p>
    {#if moving === "ollama"}
      <ConnectOllama bind:model={movingModel} />
    {:else}
      <ConnectKey provider={moving} choose={false} bind:key={movingKey} bind:model={movingModel} />
    {/if}
    <div class="foot">
      <button class="btn" onclick={() => (moving = null)}>Cancel</button>
      <button class="btn primary" disabled={!movingModel || busy} onclick={move}>Use {target.name === "On this computer" ? "this computer" : target.name}</button>
    </div>
  </div>
{/if}

{#if cloud && replacing}
  <div class="moving" in:fly={{ y: 8, duration: 220 }}>
    <p class="lead">Paste the new key from {current.maker}. The old one is replaced once the new one works.</p>
    <ConnectKey provider={settings.provider!} choose={false} bind:key={newKey} bind:model={newModel} />
    <div class="foot">
      <button class="btn" onclick={() => (replacing = false)}>Cancel</button>
      <button class="btn primary" disabled={!newKey || busy} onclick={replace}>Save the new key</button>
    </div>
  </div>
{/if}

<div class="card rows" in:fly={grow(420)}>
  {#if cloud}
    <div class="row">
      <span class="text">
        <span>API key</span>
        <span class="hint">
          {key?.kept === "file"
            ? `Kept in a file in MATHOM's data folder that only you can read, as ${words.keyStore} wasn't available.`
            : `Kept in ${words.keyStore}, not in your library.`}
        </span>
      </span>
      <span class="key-hint mono">{key?.hint}</span>
      <button class="btn" onclick={() => ((newKey = ""), (replacing = true))}>Replace</button>
      <button class="btn" disabled={busy} onclick={() => void save(api.forgetKey(settings.provider!), false)}>Forget</button>
    </div>
  {:else}
    <div class="row">
      <span class="text">
        <span>Ollama</span>
        <span class="hint">
          {#if !ollama}
            Looking for it…
          {:else if ollama.running}
            Running on this computer{ollama.version ? `, version ${ollama.version}` : ""}.
          {:else}
            Not running. Open Ollama, then check again.
          {/if}
        </span>
      </span>
      <button class="btn" onclick={() => ((ollama = null), void lookForOllama(), void test())}>Check again</button>
    </div>
  {/if}

  <div class="row">
    <span class="text">
      <span>Model</span>
      <span class="hint">
        {#if cloud}
          {current.maker} bills you for each photo you scan, at
          <button class="link" onclick={() => api.openLink(current.pricesUrl!).catch(app.fail)}>their prices</button>.
          MATHOM never charges anything.
        {:else}
          Runs on this computer, so it's free. Bigger is more careful but slower.
        {/if}
      </span>
    </span>
    <div class="models segmented">
      {#if cloud}
        {#each current.models as m (m.id)}
          <button aria-pressed={settings.model === m.id} disabled={busy} onclick={() => void save(api.setAssistant({ model: m.id }))}
            >{m.name}</button
          >
        {/each}
        {#if settings.model && !current.models.some((m) => m.id === settings.model)}
          <button aria-pressed="true">{settings.model}</button>
        {/if}
      {:else}
        {#each seeing as m (m.name)}
          <button aria-pressed={settings.model === m.name} disabled={busy} onclick={() => void save(api.setAssistant({ model: m.name }))}>
            <span>{m.name}</span>
            <span class="mono cost">{m.size ? gigabytes(m.size) : "Free"}</span>
          </button>
        {/each}
      {/if}
    </div>
  </div>

  <div class="row">
    <span class="led" class:good={result?.good && !testing} class:failed={result && !result.good && !testing} aria-hidden="true"></span>
    <span class="text">
      {#if !settings.on}
        <strong>Off</strong>
        <span class="hint">Turn it on to check the connection.</span>
      {:else if testing}
        <strong>Checking…</strong>
        <span class="hint">Asking {cloud ? current.maker : "Ollama"} about {modelName(settings.provider, settings.model)}. It's free.</span>
      {:else if result?.good}
        <strong>Connected</strong>
        <span class="hint">{result.text}</span>
      {:else if result}
        <strong>Can't reach it</strong>
        <span class="hint failed">{result.text}</span>
      {/if}
    </span>
    <button class="btn" disabled={!settings.on || testing} onclick={test}>Test again</button>
  </div>
</div>

<h3 class="label sub-label" in:fly={grow(520)}>What it sees</h3>
<div class="card rows" in:fly={grow(560)}>
  <div class="row">
    <span class="text">
      <span>Photos and receipts you scan</span>
      <span class="hint">
        {cloud ? `Sent to ${current.maker} when you scan them, and only then.` : "Read on this computer. Nothing leaves it."}
      </span>
    </span>
    <span class="always mono">WHEN YOU SCAN</span>
  </div>
  <div class="row">
    <span class="text">
      <span>The names of your rooms and furniture</span>
      <span class="hint">
        So it can suggest where things go. Nothing else from your library: not your other items, their values, notes or files.
      </span>
    </span>
    <span class="always mono">WHEN YOU SCAN</span>
  </div>
</div>

<style>
  .head-switch {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 13px;
    color: var(--muted);
    cursor: pointer;
  }

  .fresh {
    display: flex;
    align-items: center;
    gap: 14px;
    margin-bottom: 4px;
    padding: 14px 16px;
    border-radius: var(--radius-l);
    background: var(--accent-floor);
  }

  .fresh .text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 14px;
  }

  .fresh strong {
    font-weight: 500;
    color: var(--text-strong);
  }

  .fresh .text > span {
    font-size: 12px;
    color: var(--text-2);
  }

  .providers {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
    gap: 8px;
  }

  .provider {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 8px 8px 12px;
    border: 0;
    border-radius: var(--radius-l);
    background: var(--surface-2);
    text-align: left;
  }

  .provider:hover {
    background: var(--surface-3);
  }

  .provider[aria-pressed="true"] {
    background: var(--surface-4);
  }

  .provider:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  /* Where a photo goes: from this computer, along a dotted line, to the provider. */
  .swatch {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 64px;
    margin-bottom: 8px;
    padding: 0 10px;
    border-radius: var(--radius);
    background: var(--bg);
    font-size: 9.5px;
    letter-spacing: var(--caps);
    color: var(--muted);
  }

  .node {
    display: flex;
    align-items: center;
    gap: 5px;
    white-space: nowrap;
  }

  .node i {
    width: 8px;
    height: 8px;
    background: var(--surface-5);
  }

  .node i.lit {
    background: var(--accent);
    box-shadow: 0 0 8px var(--accent);
  }

  .wire {
    flex: 1;
    height: 3px;
    background: repeating-linear-gradient(90deg, var(--surface-5) 0 3px, transparent 3px 6px);
  }

  [aria-pressed="true"] .wire {
    background: repeating-linear-gradient(90deg, var(--accent) 0 3px, transparent 3px 6px);
    animation: flow 900ms linear infinite;
  }

  @keyframes flow {
    to {
      background-position: 6px 0;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    [aria-pressed="true"] .wire {
      animation: none;
    }
  }

  .stays {
    margin-left: auto;
    color: var(--faint);
  }

  .name {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 0 4px;
    font-size: 14px;
    font-weight: 500;
    color: var(--text);
  }

  [aria-pressed="true"] .name {
    color: var(--text-strong);
  }

  .note {
    padding: 0 4px;
    font-size: 12px;
    color: var(--muted);
  }

  .mark {
    width: 6px;
    height: 6px;
    background: var(--accent);
  }

  .moving {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .foot {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }

  .foot .btn:not(.primary) {
    background: var(--surface-3);
  }

  .key-hint {
    flex: none;
    padding: 8px 10px;
    border-radius: var(--radius);
    background: var(--surface-3);
    font-size: 12px;
    color: var(--text-2);
  }

  .always {
    flex: none;
    font-size: 10.5px;
    letter-spacing: var(--caps);
    color: var(--faint);
  }

  .sub-label {
    margin-top: 14px;
  }
</style>
