<script lang="ts">
  import { api } from "../api";
  import Icon from "./Icon.svelte";

  // A photo, or a quiet placeholder when there isn't one.
  let {
    src,
    size = 28,
    radius = 4,
    icon = false,
    hero,
  }: {
    src: string | null;
    size?: number;
    radius?: number;
    icon?: boolean;
    /** Marks the photo as the one that moves to the item's page (see motion.ts). */
    hero?: boolean;
  } = $props();
</script>

<span
  class="thumb"
  style:width="{size}px"
  style:height="{size}px"
  style:border-radius="{radius}px"
  data-hero={hero ? "photo" : undefined}
>
  {#if src}
    <img src={api.fileUrl(src)} alt="" loading="lazy" />
  {:else if icon}
    <Icon name="photo" size={Math.round(size * 0.45)} stroke={1.4} />
  {/if}
</span>

<style>
  .thumb {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    background: var(--surface-3);
    color: var(--ghost);
  }

  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
</style>
