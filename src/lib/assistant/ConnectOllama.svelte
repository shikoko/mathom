<script lang="ts">
  // Running the assistant on this computer takes two free things: Ollama, and
  // a model that can see photos. This finds both, and downloads the model.
  import { onMount } from "svelte";
  import { api, errorMessage, type OllamaStatus } from "../api";
  import { app } from "../app.svelte";
  import Icon from "../components/Icon.svelte";
  import { assistant } from "./assistant.svelte";
  import { OLLAMA_DOWNLOADS, gigabytes } from "./catalogue";

  /** The model to use: one that's downloaded and sees, or null until there is one. */
  let { model = $bindable(null) }: { model?: string | null } = $props();

  let status = $state<OllamaStatus | null>(null);
  let looking = $state(false);
  let failed = $state<string | null>(null);
  let offer = $state(OLLAMA_DOWNLOADS[0]);

  const seeing = $derived(status?.models.filter((m) => m.vision) ?? []);
  const download = $derived(assistant.download);
  const cells = $derived(download ? Math.round((download.completed / download.total) * 40) : 0);

  async function look() {
    looking = true;
    failed = null;
    try {
      status = await api.ollamaStatus();
      if (!model || !seeing.some((m) => m.name === model)) model = seeing[0]?.name ?? null;
    } catch (error) {
      failed = errorMessage(error);
    } finally {
      looking = false;
    }
  }

  onMount(look);

  async function get() {
    if (await assistant.get(offer.id, offer.bytes)) {
      await look();
      model = offer.id;
    }
  }
</script>

<div class="card rows">
  <div class="row">
    <span class="num mono" class:done={status?.running}>01</span>
    <span class="text">
      <span>Ollama, the free app that runs the AI</span>
      <span class="hint">
        {#if !status}
          Looking for it…
        {:else if status.running}
          Found it, running on this computer.
        {:else}
          Not found. Get it from ollama.com, open it, then check again.
        {/if}
      </span>
      {#if failed}<span class="hint failed">{failed}</span>{/if}
    </span>
    {#if status?.running}
      <span class="ok mono"><Icon name="check" size={13} stroke={2.4} /> READY</span>
    {:else if status}
      <button class="btn" onclick={() => api.openLink("https://ollama.com/download").catch(app.fail)}>Get Ollama</button>
      <button class="btn" onclick={look} disabled={looking}>{looking ? "Looking…" : "Check again"}</button>
    {/if}
  </div>

  <div class="row" class:off={!status?.running}>
    <span class="num mono" class:done={!!model}>02</span>
    <span class="text">
      <span>A model that can see photos</span>
      {#if seeing.length === 1}
        <span class="hint">{seeing[0].name}, downloaded.</span>
      {:else if seeing.length > 1}
        <span class="hint">You have {seeing.length}. Pick one; you can change it later.</span>
      {:else if download}
        <span class="hint">Downloading {download.model}. It keeps going if you leave Settings.</span>
        <span class="bar" aria-hidden="true">
          {#each Array(40) as _, i (i)}<i class:on={i < cells}></i>{/each}
        </span>
      {:else}
        <span class="hint">
          {offer.id}, {gigabytes(offer.bytes)}. {offer.note}
          {#each OLLAMA_DOWNLOADS.filter((d) => d.id !== offer.id) as other (other.id)}
            <button class="link" onclick={() => (offer = other)}>
              {other.bytes < offer.bytes ? "Less memory? Get" : "More memory? Get"} {other.id} ({gigabytes(other.bytes)})
            </button>
          {/each}
        </span>
      {/if}
      {#if assistant.downloadError && !download}<span class="hint failed">{assistant.downloadError}</span>{/if}
    </span>
    {#if seeing.length === 1}
      <span class="ok mono"><Icon name="check" size={13} stroke={2.4} /> READY</span>
    {:else if seeing.length > 1}
      <div class="models segmented">
        {#each seeing as m (m.name)}
          <button aria-pressed={model === m.name} onclick={() => (model = m.name)}>
            <span>{m.name}</span>
            <span class="mono cost">{gigabytes(m.size)}</span>
          </button>
        {/each}
      </div>
    {:else if download}
      <span class="amount mono">{(download.completed / 1e9).toFixed(1)} / {gigabytes(download.total)}</span>
      <button class="btn" onclick={() => assistant.stop()}>Stop</button>
    {:else}
      <button class="btn" onclick={get} disabled={!status?.running}>Download</button>
    {/if}
  </div>
</div>
