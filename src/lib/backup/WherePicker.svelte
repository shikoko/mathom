<script lang="ts">
  // Where a backup goes, or where to look for one: a folder that a cloud
  // drive's app keeps in step (found by MATHOM), a disk, or any folder
  // picked by hand. Shared by setting up and by restoring.
  import { onMount } from "svelte";
  import { api, type BackupPlace } from "../api";
  import Icon from "../components/Icon.svelte";
  import { os } from "../platform";

  let { folder = $bindable(), restoring = false }: { folder: string | null; restoring?: boolean } = $props();

  let found = $state<BackupPlace[]>([]);
  /** A folder picked by hand, kept in the list once picked. */
  let other = $state<string | null>(null);

  onMount(async () => {
    found = await api.backupPlaces().catch(() => []);
    if (folder && !found.some((p) => p.path === folder)) other = folder;
    else if (!folder && found.length) folder = found[0].path;
  });

  async function choose() {
    const picked = await api.pickFolder(restoring ? "Choose the folder your backup is in" : "Choose a folder for backups");
    if (!picked) return;
    other = found.some((p) => p.path === picked) ? null : picked;
    folder = picked;
  }

  function note(p: BackupPlace) {
    if (!p.cloud) return "A disk";
    return `${p.name} keeps it in step`;
  }
</script>

<div class="where card">
  <p class="label">
    {restoring ? "Where it might be" : found.length ? "Folders MATHOM found" : "A folder on this computer"}
  </p>
  <div class="rows" role="radiogroup" aria-label="Folder">
    {#each found as p (p.path)}
      <button class="row" role="radio" aria-checked={folder === p.path} onclick={() => (folder = p.path)}>
        <span class="dot" aria-hidden="true"></span>
        <Icon name={p.cloud ? "cloud" : "folder"} size={16} />
        <span class="text"><span>{p.name}</span><span class="mono path">{p.path}</span></span>
        <span class="hint">{note(p)}</span>
      </button>
    {/each}
    {#if other}
      <button class="row" role="radio" aria-checked={folder === other} onclick={() => (folder = other)}>
        <span class="dot" aria-hidden="true"></span>
        <Icon name="folder" size={16} />
        <span class="text"><span>Picked by you</span><span class="mono path">{other}</span></span>
      </button>
    {/if}
    <button class="row other" onclick={choose}>
      <Icon name="plus" size={15} /><span class="text"><span>Choose {found.length || other ? "another" : "a"} folder…</span></span>
    </button>
  </div>
  {#if !restoring}
    <p class="aside">
      Google Drive, OneDrive, Dropbox and iCloud Drive's apps upload what MATHOM writes in their folder; a USB disk keeps it
      at home. MATHOM makes a folder called MATHOM in it, and only ever writes whole, encrypted files there.
      {#if os === "linux"}Google's Drive app is only made for Windows and Mac.{/if}
    </p>
  {/if}
</div>

<style>
  .where {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 16px;
  }

  .rows {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 12px;
    border: none;
    border-radius: var(--radius);
    background: none;
    text-align: left;
    color: var(--text);
  }

  .row:hover,
  .row[aria-checked="true"] {
    background: var(--surface-3);
  }

  .row :global(svg) {
    flex: none;
    color: var(--muted);
  }

  .dot {
    flex: none;
    width: 10px;
    height: 10px;
    border-radius: 2px;
    box-shadow: inset 0 0 0 1.5px var(--surface-5);
  }

  .row[aria-checked="true"] .dot {
    background: var(--accent);
    box-shadow: 0 0 8px var(--accent);
  }

  .row.other {
    color: var(--muted);
  }

  .text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 14px;
  }

  .path {
    overflow-wrap: anywhere;
  }

  .path,
  .hint {
    font-size: 12px;
    color: var(--muted);
  }

  .aside {
    font-size: 12px;
    line-height: 1.5;
    color: var(--muted);
  }
</style>
