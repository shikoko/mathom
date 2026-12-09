<script lang="ts">
  // How sure the assistant is of what something is, as three LED cells.
  let { sure }: { sure: 1 | 2 | 3 } = $props();
  const words = ["", "Not sure what it is", "Fairly sure what it is", "Sure what it is"];
</script>

<span class="sure s{sure}" title={words[sure]} role="img" aria-label={words[sure]}>
  {#each [1, 2, 3] as n (n)}<i class:on={n <= sure}></i>{/each}
</span>

<style>
  .sure {
    display: inline-flex;
    gap: 2px;
    flex: none;
  }

  i {
    width: 5px;
    height: 5px;
    background: var(--surface-4);
  }

  i.on {
    background: var(--text-2);
  }

  .s3 i.on {
    background: var(--accent);
  }

  .s1 i.on {
    background: var(--notice);
  }
</style>
