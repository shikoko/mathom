<script lang="ts">
  // The AI assistant's page in Settings: the two-step setup until it's set
  // up, then everything about it. Below it, AI apps, which need no setup,
  // and the 3D maker, which needs a key of its own.
  import { onMount } from "svelte";
  import { app } from "../app.svelte";
  import MakerSettings from "../furnish/MakerSettings.svelte";
  import AiApps from "./AiApps.svelte";
  import "./assistant.css";
  import { assistant } from "./assistant.svelte";
  import Panel from "./Panel.svelte";
  import Setup from "./Setup.svelte";

  onMount(() => {
    assistant.load().catch(app.fail);
  });
</script>

<section class="assistant" aria-label="AI assistant">
  {#if assistant.settings?.provider}
    <Panel settings={assistant.settings} />
  {:else if assistant.settings}
    <Setup />
  {/if}
  <AiApps />
  <MakerSettings />
</section>
