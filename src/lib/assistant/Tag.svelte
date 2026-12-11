<script lang="ts">
  // Says where a value came from: read off the photo, or the assistant's guess.
  let { seen }: { seen: boolean } = $props();
</script>

<span class="source mono" class:seen title={seen ? "Read off the photo" : "The assistant's guess"}>
  {seen ? "SEEN" : "GUESS"}
</span>

<style>
  .source {
    flex: none;
    padding: 2px 5px;
    border-radius: 3px;
    background: var(--surface-3);
    color: var(--faint);
    font-size: 9.5px;
    font-weight: 600;
    letter-spacing: var(--caps);
    line-height: 12px;
  }

  .seen {
    background: var(--accent-floor);
    color: var(--accent);
  }
</style>
