<script lang="ts">
  // AI apps: Claude, Cursor and other apps that speak MCP can look things up
  // in the library through `mathom mcp`. Off until it's turned on here; once
  // it's on, it shows what to paste into each app, and Changes lets them
  // change things too.
  import { onMount } from "svelte";
  import { fly } from "svelte/transition";
  import { api, type AiApps } from "../api";
  import { app } from "../app.svelte";
  import AiChanges from "./AiChanges.svelte";
  import { APPS, snippet, type AppId } from "./ai-apps";

  let apps = $state<AiApps | null>(null);
  let busy = $state(false);
  let chosen = $state<AppId>("claude");
  let copied = $state(false);
  let code = $state<HTMLElement>();

  onMount(() => {
    api.aiApps().then((a) => (apps = a), app.fail);
  });

  async function turn(on: boolean) {
    busy = true;
    try {
      apps = await api.setAiApps(on);
    } catch (error) {
      app.fail(error);
    } finally {
      busy = false;
    }
  }

  const shown = $derived(apps ? snippet(chosen, apps) : null);

  let timer: ReturnType<typeof setTimeout> | undefined;
  async function copy() {
    if (!shown) return;
    try {
      await navigator.clipboard.writeText(shown.text);
      copied = true;
      clearTimeout(timer);
      timer = setTimeout(() => (copied = false), 1600);
    } catch {
      // Without the clipboard, select it to copy by hand.
      if (code) getSelection()?.selectAllChildren(code);
    }
  }
</script>

<div class="section-head ai-head">
  <h3 id="ai-apps" class="label">AI apps</h3>
  <label class="head-switch">
    <span>{apps?.on ? "On" : "Off"}</span>
    <input
      type="checkbox"
      role="switch"
      class="switch"
      aria-labelledby="ai-apps"
      checked={apps?.on ?? false}
      disabled={!apps || busy}
      onchange={(e) => void turn(e.currentTarget.checked)}
    />
  </label>
</div>

<p class="lead">
  Let AI apps on this computer, like Claude, Cursor or Claude Code, look things up in your library, so you can ask them
  “where’s the drill?” or “which warranties end this year?”. They can only read it, unless you turn on Changes below.
</p>

{#if apps?.on && shown}
  <div class="card connect" in:fly={{ y: 8, duration: 220 }}>
    <div class="segmented" role="group" aria-label="Connect an app">
      {#each APPS as a (a.id)}
        <button aria-pressed={chosen === a.id} onclick={() => (chosen = a.id)}>{a.name}</button>
      {/each}
    </div>
    <p class="hint steps">{shown.steps}</p>
    <div class="code">
      <pre class="mono" bind:this={code}>{shown.text}</pre>
      <button class="btn copy" onclick={copy}>{copied ? "Copied" : "Copy"}</button>
    </div>
    {#if apps.warning}
      <p class="hint failed">{apps.warning}</p>
    {/if}
  </div>
{/if}

<h3 class="label sub-label">What they see</h3>
<div class="card rows">
  <div class="row">
    <span class="text">
      <span>Your things and where they are</span>
      <span class="hint">
        Names, places, prices, dates, shops, serial numbers, notes and your own fields, when you ask an app something
        that needs them. The app sends what it reads to its AI, like Anthropic’s for Claude.
      </span>
    </span>
    <span class="always mono">WHEN YOU ASK</span>
  </div>
  {#if !apps?.changes}
    <div class="row">
      <span class="text">
        <span>Nothing changes</span>
        <span class="hint">They can’t add, change or delete anything. Turning this off stops them straight away.</span>
      </span>
      <span class="always mono">READ ONLY</span>
    </div>
  {/if}
  <div class="row">
    <span class="text">
      <span>Not the vault</span>
      <span class="hint">What you keep in the vault stays out of sight, even while it’s open.</span>
    </span>
    <span class="always mono">NEVER</span>
  </div>
</div>

{#if apps?.on}
  <AiChanges {apps} onapps={(a) => (apps = a)} />
{/if}

<style>
  .ai-head {
    margin-top: 28px;
  }

  .head-switch {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 13px;
    color: var(--muted);
    cursor: pointer;
  }

  .connect {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 12px 16px 16px;
  }

  .connect .segmented {
    align-self: flex-start;
    background: var(--surface-1);
  }

  .steps {
    font-size: 13px;
    color: var(--text-2);
  }

  .code {
    position: relative;
  }

  pre {
    margin: 0;
    padding: 14px 16px;
    padding-right: 88px;
    border-radius: var(--radius);
    background: var(--bg);
    font-size: 12px;
    line-height: 1.6;
    color: var(--text);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    user-select: text;
  }

  .copy {
    position: absolute;
    top: 8px;
    right: 8px;
    background: var(--surface-3);
  }

  .copy:hover {
    background: var(--surface-4);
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
