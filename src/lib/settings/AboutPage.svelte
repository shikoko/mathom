<script lang="ts">
  // Settings › About: the version, the licence and where the source is.
  import { api } from "../api";
  import { app } from "../app.svelte";
  import { isBeta, updates } from "../updates.svelte";

  const SOURCE = "https://github.com/shikoko/mathom";
</script>

<section aria-labelledby="version">
  <h3 id="version" class="label">Version</h3>
  <div class="card about">
    <p class="version">
      <span class="mono">{updates.version ? `Version ${updates.version}` : app.preview ? "Preview" : "Version unknown"}</span>
      {#if isBeta(updates.version)}<span class="beta mono">BETA</span>{/if}
    </p>
    <p class="muted">Free and open source, under the MIT licence. Copyright © 2026 Bogdan Roatis.</p>
    <div class="links">
      <button class="btn" onclick={() => api.openLink(SOURCE).catch(app.fail)}>Source code</button>
      <button class="btn" onclick={() => api.openLink(`${SOURCE}/releases`).catch(app.fail)}>Release notes</button>
    </div>
  </div>
</section>

<style>
  .about {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 16px;
    font-size: 13px;
  }

  .version {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 14px;
    color: var(--text-strong);
  }

  .beta {
    padding: 2px 6px;
    border-radius: var(--radius-s);
    background: var(--accent-floor);
    color: var(--accent);
    font-size: 11px;
    letter-spacing: var(--caps);
  }

  .links {
    display: flex;
    gap: 8px;
    margin-top: 6px;
  }

  .links .btn {
    background: var(--surface-3);
  }

  .links .btn:hover {
    background: var(--surface-4);
  }
</style>
