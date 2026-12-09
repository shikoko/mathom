<script lang="ts">
  // The app icon's block cursor, blinking, sized to the text around it.
  let { size = "1em" }: { size?: string } = $props();
</script>

<i style:height={size} style:width="calc({size} / 2)" aria-hidden="true"></i>

<style>
  i {
    display: inline-block;
    flex: none;
    vertical-align: -0.12em;
    background: var(--accent);
    animation: blink 1.06s steps(1) infinite;
  }

  @keyframes blink {
    50% {
      opacity: 0;
    }
  }
</style>
