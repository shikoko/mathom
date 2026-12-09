<script lang="ts">
  // Over Home while the sample home is loaded: what it is, and the way to
  // start your own, which takes it away again.
  let { onclear }: { onclear: () => void } = $props();
</script>

<div class="strip">
  <span class="label tag">Sample</span>
  <p>You're looking around a sample home. Starting your own takes it away, with anything you added to it.</p>
  <button class="btn primary" onclick={onclear}>Start my own home</button>
</div>

<style>
  .strip {
    flex: none;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 6px 6px 6px 12px;
    border-radius: var(--radius-l);
    background: var(--surface-2);
  }

  .tag {
    padding: 2px 6px;
    border-radius: var(--radius-s);
    background: var(--accent);
    color: var(--accent-ink);
  }

  p {
    flex: 1;
    min-width: 0;
    font-size: 14px;
    color: var(--text-2);
  }

  .btn {
    flex: none;
    height: 32px;
    padding: 0 12px;
    font-size: 13px;
  }
</style>
