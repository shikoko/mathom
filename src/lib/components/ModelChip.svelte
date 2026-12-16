<!-- "+ Scan" over a piece (or the room) in a set on the 3D house: add a 3D scan of it, or see
     or replace the one it has. -->
<script lang="ts">
  import Icon from "./Icon.svelte";

  interface Props {
    /** Where on the house: the chip sits just above. */
    x: number;
    y: number;
    name: string;
    /** It has a scan already. */
    has: boolean;
    /** The pointer's over it, or has left it. */
    onover: (over: boolean) => void;
    onclick: () => void;
  }

  let { x, y, name, has, onover, onclick }: Props = $props();
</script>

<button
  class="model-chip"
  style:left="{x}px"
  style:top="{y}px"
  onpointerenter={() => onover(true)}
  onpointerleave={() => onover(false)}
  {onclick}
  title={has ? `See or replace ${name}'s scan` : `Add a 3D scan of ${name}`}><Icon name={has ? "scan" : "plus"} size={12} stroke={2} />Scan</button
>

<style>
  .model-chip {
    position: absolute;
    z-index: 2;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 24px;
    padding: 0 9px 0 7px;
    border: 0;
    border-radius: var(--radius-s);
    background: var(--accent);
    color: var(--accent-ink);
    font-family: var(--mono);
    font-size: 11px;
    font-weight: 600;
    letter-spacing: var(--caps);
    text-transform: uppercase;
    transform: translate(-50%, calc(-100% - 10px));
    box-shadow: 0 4px 14px var(--shadow);
    animation: chip-in 0.18s ease-out;
  }

  .model-chip:hover {
    background: var(--accent-hover);
  }

  @keyframes chip-in {
    from {
      opacity: 0;
      transform: translate(-50%, calc(-100% - 4px));
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .model-chip {
      animation: none;
    }
  }
</style>
