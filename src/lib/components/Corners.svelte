<script lang="ts">
  // LED-dot brackets at the four corners of whatever holds it, like the
  // dock's selection. The holder needs position: relative.
  let { arm = 13, tone = "var(--accent)" }: { arm?: number; tone?: string } = $props();
</script>

<span class="corners" style:--arm="{arm}px" style:--tone={tone} aria-hidden="true">
  <i class="nw"></i><i class="ne"></i><i class="sw"></i><i class="se"></i>
</span>

<style>
  .corners {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }

  i {
    position: absolute;
    width: var(--arm);
    height: var(--arm);
  }

  i::before,
  i::after {
    content: "";
    position: absolute;
    left: 0;
    top: 0;
    width: var(--arm);
    height: 3px;
    background: repeating-linear-gradient(90deg, var(--tone) 0 3px, transparent 3px 5px);
  }

  i::after {
    width: 3px;
    height: var(--arm);
    background: repeating-linear-gradient(180deg, var(--tone) 0 3px, transparent 3px 5px);
  }

  .nw {
    top: 0;
    left: 0;
  }

  .ne {
    top: 0;
    right: 0;
    transform: scaleX(-1);
  }

  .sw {
    bottom: 0;
    left: 0;
    transform: scaleY(-1);
  }

  .se {
    bottom: 0;
    right: 0;
    transform: scale(-1, -1);
  }
</style>
