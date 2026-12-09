<script lang="ts">
  import { app } from "../app.svelte";
  import Icon from "./Icon.svelte";
</script>

<div class="toasts" role="status" aria-live="polite">
  {#each app.toasts as toast (toast.id)}
    <div class="toast">
      <span>{toast.text}</span>
      <button aria-label="Dismiss" onclick={() => app.dismiss(toast.id)}><Icon name="close" size={14} /></button>
    </div>
  {/each}
</div>

<style>
  .toasts {
    position: fixed;
    right: 20px;
    bottom: 88px;
    z-index: 50;
    display: flex;
    flex-direction: column;
    gap: 8px;
    max-width: 380px;
  }

  .toast {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    padding: 12px 12px 12px 16px;
    border-radius: var(--radius-l);
    background: var(--surface-4);
    box-shadow: 0 12px 32px color-mix(in srgb, var(--shadow) 50%, transparent);
    font-size: 14px;
  }

  .toast span {
    flex: 1;
    padding-top: 2px;
  }

  button {
    display: flex;
    padding: 4px;
    border: 0;
    border-radius: var(--radius-s);
    background: transparent;
    color: var(--muted);
  }

  button:hover {
    background: var(--surface-5);
  }
</style>
