<script lang="ts">
  import { app } from "../app.svelte";
  import { longToday } from "../format";
  import { paths, router } from "../router.svelte";
  import Icon from "./Icon.svelte";
  import Logo from "./Logo.svelte";
  import ThemeMenu from "./ThemeMenu.svelte";

  let { onAdd }: { onAdd: () => void } = $props();
  const today = longToday();
  const mac = navigator.platform.toLowerCase().includes("mac");
</script>

<header>
  <div class="left">
    <a href={paths.home()} class="logo"><Logo /></a>
    <span class="date">{today}</span>
    {#if app.preview}
      <span class="preview mono" title="Running in a browser with sample data. Changes are lost on reload.">PREVIEW</span>
    {/if}
  </div>
  <div class="right">
    <ThemeMenu />
    {#if router.current.name !== "search" && !app.editingPlan}
      <a href={paths.search()} class="find" aria-keyshortcuts="/ {mac ? 'Meta+K' : 'Control+K'}">
        <Icon name="search" size={15} stroke={2} />
        <span>Where did I put…</span>
        <kbd class="mono">/</kbd>
      </a>
    {/if}
    {#if router.current.name !== "add" && router.current.name !== "edit" && !app.editingPlan}
      <button class="btn primary" onclick={onAdd} aria-keyshortcuts={mac ? "Meta+N" : "Control+N"}>Add item</button>
    {/if}
  </div>
</header>

<style>
  header {
    display: flex;
    flex-wrap: wrap;
    gap: 16px;
    justify-content: space-between;
    align-items: center;
    min-height: 44px;
    padding: 20px 24px 0;
  }

  .left,
  .right {
    display: flex;
    align-items: center;
    gap: 16px;
  }

  .right {
    gap: 8px;
  }

  .logo {
    display: flex;
    padding: 4px 0;
  }

  .date {
    font-size: 14px;
    color: var(--muted);
  }

  .preview {
    padding: 2px 6px;
    border-radius: var(--radius-s);
    background: var(--surface-2);
    color: var(--faint);
    font-size: 11px;
    letter-spacing: 0.04em;
  }

  .find {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 260px;
    height: 40px;
    padding: 0 10px 0 12px;
    border-radius: var(--radius);
    background: var(--surface-2);
    color: var(--faint);
    font-size: 14px;
  }

  .find:hover {
    background: var(--surface-3);
  }

  .find :global(svg) {
    color: var(--muted);
  }

  .find span {
    flex: 1;
  }

  kbd {
    padding: 1px 6px;
    border-radius: var(--radius-s);
    background: var(--surface-4);
    color: var(--muted);
    font-size: 11px;
  }
</style>
