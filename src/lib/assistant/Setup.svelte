<script lang="ts">
  // Setting the assistant up starts simple: one question (where should it
  // think?), then only what that answer needs. Nothing is spent on the way:
  // there's no trial scan, and checking a key is free.
  import { fade, fly } from "svelte/transition";
  import { api, errorMessage, type ProviderId } from "../api";
  import Corners from "../components/Corners.svelte";
  import Icon from "../components/Icon.svelte";
  import { assistant } from "./assistant.svelte";
  import ConnectKey from "./ConnectKey.svelte";
  import ConnectOllama from "./ConnectOllama.svelte";

  let stage = $state<"choose" | "connect">("choose");
  let where = $state<"here" | "cloud" | null>(null);

  let localModel = $state<string | null>(null);
  let cloud = $state<ProviderId>("anthropic");
  let key = $state("");
  let cloudModel = $state<string | null>(null);

  let turning = $state(false);
  let failed = $state<string | null>(null);

  const choices = [
    {
      id: "here" as const,
      title: "On this computer",
      text: "Nothing leaves your computer and it's free. It's slower and misses more, and it needs Ollama, a free app, plus a download of 3 to 6 GB.",
      meters: [
        { label: "PRIVATE", value: 5 },
        { label: "FAST", value: 2 },
        { label: "ACCURATE", value: 3 },
      ],
      cost: "FREE",
    },
    {
      id: "cloud" as const,
      title: "With an AI provider",
      text: "Quicker and better at reading labels. What you scan, and papers you have it read or ask about, is sent to the provider you pick, and you pay them for what you use.",
      meters: [
        { label: "PRIVATE", value: 2 },
        { label: "FAST", value: 5 },
        { label: "ACCURATE", value: 5 },
      ],
      // What a scan costs depends on the provider, the model and the photo,
      // and prices change, so it's theirs to say.
      cost: "PAY AS YOU GO",
    },
  ];
  const choice = $derived(choices.find((c) => c.id === where));
  const ready = $derived(where === "here" ? !!localModel : !!key && !!cloudModel);

  async function turnOn() {
    turning = true;
    failed = null;
    try {
      const settings =
        where === "here"
          ? await api.turnOnAssistant("ollama", localModel!)
          : await api.turnOnAssistant(cloud, cloudModel!, key);
      assistant.fresh = true;
      assistant.set(settings);
    } catch (error) {
      failed = errorMessage(error);
    } finally {
      turning = false;
    }
  }
</script>

<div class="section-head">
  <h3 class="label">Set up</h3>
  <span class="step-count mono">OFF · STEP {stage === "choose" ? 1 : 2} OF 2</span>
</div>

{#if stage === "choose"}
  <div class="step" in:fade={{ duration: 200 }}>
    <p class="lead">
      Let an AI look at photos of your things and receipts, and suggest items for you to check.
      <strong>First, where should it think?</strong>
    </p>
    <div class="choices">
      {#each choices as c (c.id)}
        <button class="choice" aria-pressed={where === c.id} onclick={() => (where = c.id)}>
          {#if where === c.id}<Corners arm={14} />{/if}
          <span class="diagram mono" aria-hidden="true">
            <span class="node"><i class="lit"></i>YOUR COMPUTER</span>
            {#if c.id === "cloud"}
              <span class="wire"></span>
              <span class="node">PROVIDER<i></i></span>
            {:else}
              <span class="stays">EVERYTHING STAYS HERE</span>
            {/if}
          </span>
          <span class="title">{c.title}</span>
          <span class="text">{c.text}</span>
          <span class="meters mono">
            {#each c.meters as m (m.label)}
              <span class="meter">
                <span class="m-label">{m.label}</span>
                <span class="m-cells">
                  {#each [1, 2, 3, 4, 5] as n (n)}<i class:on={n <= m.value}></i>{/each}
                </span>
              </span>
            {/each}
            <span class="meter">
              <span class="m-label">COST</span>
              <span class="m-cost">{c.cost}</span>
            </span>
          </span>
        </button>
      {/each}
    </div>
    <div class="foot">
      <span class="muted small">You can change this later.</span>
      <button class="btn primary" disabled={!where} onclick={() => (stage = "connect")}>Continue</button>
    </div>
  </div>
{:else}
  <div class="step" in:fly={{ y: 8, duration: 260 }}>
    <div class="picked">
      <span class="cell" aria-hidden="true"></span>
      <span class="picked-name">{choice?.title}</span>
      <span class="picked-cost mono">{choice?.cost}</span>
      <button class="link change" onclick={() => (stage = "choose")}>Change</button>
    </div>

    {#if where === "here"}
      <p class="lead">Two things to get, both free. MATHOM finds them by itself.</p>
      <ConnectOllama bind:model={localModel} />
    {:else}
      <p class="lead">Pick a provider and paste your key. You only pay for what you scan.</p>
      <ConnectKey bind:provider={cloud} bind:key bind:model={cloudModel} />
    {/if}

    {#if failed}<p class="hint failed">{failed}</p>{/if}
    <div class="foot">
      <button class="btn" onclick={() => (stage = "choose")}><Icon name="back" size={14} /> Back</button>
      <button class="btn primary" disabled={!ready || turning} onclick={turnOn}>{turning ? "Turning on…" : "Turn on"}</button>
    </div>
  </div>
{/if}

<style>
  .step-count {
    font-size: 11px;
    letter-spacing: var(--caps);
    color: var(--faint);
  }

  .step {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .small {
    font-size: 12px;
  }

  .choices {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }

  .choice {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 8px 8px 14px;
    border: 0;
    border-radius: var(--radius-l);
    background: var(--surface-2);
    text-align: left;
  }

  .choice:hover,
  .choice[aria-pressed="true"] {
    background: var(--surface-3);
  }

  .choice:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  /* Where a photo goes: it stays, or it travels a dotted line to the provider. */
  .diagram {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 64px;
    margin-bottom: 4px;
    padding: 0 14px;
    border-radius: var(--radius);
    background: var(--bg);
    font-size: 10px;
    letter-spacing: var(--caps);
    color: var(--muted);
  }

  .node {
    display: flex;
    align-items: center;
    gap: 7px;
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

  .title {
    padding: 0 6px;
    font-size: 16px;
    font-weight: 600;
    color: var(--text-strong);
  }

  .text {
    padding: 0 6px;
    font-size: 13px;
    line-height: 1.5;
    color: var(--muted);
  }

  .meters {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px 18px;
    margin-top: 4px;
    padding: 0 6px;
    font-size: 10px;
    letter-spacing: var(--caps);
  }

  .meter {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .m-label {
    color: var(--faint);
  }

  .m-cells {
    display: flex;
    gap: 3px;
  }

  .m-cells i {
    width: 8px;
    height: 8px;
    background: var(--surface-4);
  }

  .m-cells i.on {
    background: var(--text-2);
  }

  [aria-pressed="true"] .m-cells i.on {
    background: var(--accent);
  }

  .m-cost {
    color: var(--text);
  }

  .foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-top: 4px;
  }

  .foot .btn:not(.primary) {
    background: var(--surface-2);
  }

  .foot .primary {
    min-width: 120px;
  }

  .picked {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px 16px;
    border-radius: var(--radius-l);
    background: var(--surface-2);
  }

  .cell {
    width: 8px;
    height: 8px;
    background: var(--accent);
    box-shadow: 0 0 8px var(--accent);
  }

  .picked-name {
    font-size: 14px;
    font-weight: 500;
    color: var(--text-strong);
  }

  .picked-cost {
    font-size: 11px;
    letter-spacing: var(--caps);
    color: var(--faint);
  }

  .change {
    margin-left: auto;
    font-size: 13px;
  }
</style>
