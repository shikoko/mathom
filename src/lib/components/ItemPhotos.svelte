<!-- An item's photos on its page's big panel: the one picked, the way to the
     next and back, and a strip of them to pick from, add to or take one away. -->
<script lang="ts">
  import { api, type Attachment } from "../api";
  import Icon from "./Icon.svelte";

  interface Props {
    photos: Attachment[];
    /** The item's name, to describe the photo. */
    name: string;
    /** Which photo shows. */
    index?: number;
    busy: boolean;
    onstep: (by: number) => void;
    onadd: () => void;
    onremove: (photo: Attachment) => void;
  }

  let { photos, name, index = $bindable(0), busy, onstep, onadd, onremove }: Props = $props();

  const photo = $derived(photos[Math.min(index, photos.length - 1)]);
</script>

{#if photo}
  <div class="photo">
    <img src={api.fileUrl(photo.path)} alt={name} />
    {#if photos.length > 1}
      <button class="turn back" aria-label="Previous photo" title="Previous photo" onclick={() => onstep(-1)}>
        <Icon name="chevron" size={20} stroke={2} />
      </button>
      <button class="turn" aria-label="Next photo" title="Next photo" onclick={() => onstep(1)}>
        <Icon name="chevron" size={20} stroke={2} />
      </button>
    {/if}
    <div class="strip">
      {#each photos as p, i (p.id)}
        <button class="thumb" aria-label="Show photo {i + 1}" aria-pressed={p === photo} onclick={() => (index = i)}>
          <img src={api.fileUrl(p.path)} alt="" />
        </button>
      {/each}
      <button class="thumb add" aria-label="Add photos" title="Add photos" onclick={onadd} disabled={busy}>
        <Icon name="plus" size={16} stroke={2} />
      </button>
      <button class="thumb add drop" aria-label="Remove this photo" title="Remove this photo" onclick={() => onremove(photo)}>
        <Icon name="trash" size={15} />
      </button>
    </div>
  </div>
{/if}

<style>
  .photo {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 52px 56px 76px;
  }

  .photo > img {
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
    border-radius: var(--radius-s);
  }

  .turn {
    position: absolute;
    top: 50%;
    right: 12px;
    display: flex;
    padding: 10px;
    border: 0;
    border-radius: var(--radius);
    background: color-mix(in srgb, var(--surface-2) 85%, transparent);
    color: var(--text);
    translate: 0 -50%;
    opacity: 0;
    transition: opacity 0.15s ease;
  }

  .turn.back {
    right: auto;
    left: 12px;
    rotate: 180deg;
  }

  .photo:hover .turn,
  .turn:focus-visible {
    opacity: 1;
  }

  .turn:hover {
    background: var(--surface-4);
  }

  .strip {
    position: absolute;
    left: 50%;
    bottom: 18px;
    display: flex;
    gap: 6px;
    max-width: calc(100% - 96px);
    overflow-x: auto;
    translate: -50% 0;
  }

  .thumb {
    position: relative;
    flex: none;
    width: 40px;
    height: 40px;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    overflow: hidden;
    border: 0;
    border-radius: var(--radius-s);
    background: var(--surface-2);
    color: var(--faint);
  }

  .thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    opacity: 0.55;
  }

  .thumb[aria-pressed="true"] img,
  .thumb:hover img {
    opacity: 1;
  }

  .thumb[aria-pressed="true"]::after {
    content: "";
    position: absolute;
    left: 8px;
    right: 8px;
    bottom: 4px;
    height: 2px;
    border-radius: 1px;
    background: var(--accent);
  }

  .thumb.drop {
    margin-left: 8px;
  }

  .thumb.add:hover:not(:disabled) {
    background: var(--surface-4);
    color: var(--text);
  }
</style>
