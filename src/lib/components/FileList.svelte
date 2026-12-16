<script lang="ts" generics="T extends { id: string; fileName: string; label: string | null; size: number }">
  // Files as chips: each opens with the app the system uses for it, and can
  // be taken off with its ×; the last chip adds more. An item's page and a
  // renewal's panel show their files with it.
  import { fileSize } from "../format";
  import Icon from "./Icon.svelte";

  let {
    files,
    onopen,
    onremove,
    onadd,
    adding = false,
    addText = "Add a file",
    canRemove = () => true,
  }: {
    files: T[];
    onopen: (file: T) => void;
    onremove: (file: T) => void;
    onadd: () => void;
    /** Files are being picked or copied in: the add chip waits. */
    adding?: boolean;
    addText?: string;
    /** Whether a file can be taken off here; it's open-only otherwise. */
    canRemove?: (file: T) => boolean;
  } = $props();
</script>

<div class="file-list">
  {#each files as file (file.id)}
    <div class="file">
      <button class="open" onclick={() => onopen(file)} title="Open {file.fileName}">
        <Icon name="file" />
        <span class="file-name">{file.fileName}</span>
        <span class="mono size">{file.label?.toUpperCase() ?? fileSize(file.size)}</span>
      </button>
      {#if canRemove(file)}
        <button class="remove-file" aria-label="Remove {file.fileName}" onclick={() => onremove(file)}>
          <Icon name="close" size={14} />
        </button>
      {/if}
    </div>
  {/each}
  <button class="file add-file" onclick={onadd} disabled={adding}>
    <Icon name="plus" />{addText}
  </button>
</div>

<style>
  .file-list {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    min-width: 0;
  }

  .file {
    display: flex;
    align-items: center;
    max-width: 320px;
    min-height: 40px;
    border: 0;
    border-radius: var(--radius);
    background: var(--surface-2);
  }

  .file:hover {
    background: var(--surface-3);
  }

  .open {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 40px;
    padding: 0 4px 0 12px;
    border: 0;
    background: transparent;
    font-size: 13px;
    text-align: left;
  }

  .open:last-child {
    padding-right: 12px;
  }

  .open :global(svg) {
    flex: none;
    color: var(--muted);
  }

  .file-name {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .size {
    font-size: 11px;
    color: var(--faint);
  }

  .remove-file {
    display: flex;
    margin-right: 4px;
    padding: 6px;
    border: 0;
    border-radius: var(--radius);
    background: transparent;
    color: var(--faint);
    opacity: 0;
  }

  .file:hover .remove-file,
  .remove-file:focus-visible {
    opacity: 1;
  }

  .remove-file:hover {
    background: var(--surface-4);
    color: var(--text);
  }

  .add-file {
    gap: 8px;
    padding: 0 12px;
    background: transparent;
    color: var(--faint);
    font-size: 13px;
  }

  .add-file:hover:not(:disabled) {
    color: var(--text);
  }
</style>
