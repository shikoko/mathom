<script lang="ts">
  // One paper, beside the list: its pages as they are, with words looked for
  // lit; what it is, its number to copy, when it ends and the renewal that
  // reminds you, where the original is kept, the item it's for, what the
  // assistant read off it, and its files. Edit and delete at the foot.
  import { untrack } from "svelte";
  import { cubicOut } from "svelte/easing";
  import { fly } from "svelte/transition";
  import type { Paper } from "../api";
  import FileList from "../components/FileList.svelte";
  import Icon from "../components/Icon.svelte";
  import { daysUntil, shortDate } from "../format";
  import { words } from "../platform";
  import { paths } from "../router.svelte";
  import { when } from "../renewals/model";
  import { findWords, keptIn, kindOne, pagesOf } from "./model";
  import PageView from "./PageView.svelte";
  import PaperFacts from "./PaperFacts.svelte";
  import { papers } from "./state.svelte";

  let { paper: p, onclose }: { paper: Paper; onclose: () => void } = $props();

  const pages = $derived(pagesOf(p));
  const at = $derived(pages[Math.min(papers.page, pages.length - 1)] ?? null);
  const days = $derived(p.ends ? daysUntil(p.ends) : null);
  const kept = $derived(keptIn(p.placePath));
  const files = $derived(
    p.files.map((f) => ({ ...f, label: f.pages && f.pages > 1 ? `${f.pages} pages` : null })),
  );
  /** A fact or an answer pointed at on this page, or else the words looked for. */
  const look = $derived(
    papers.look && papers.look.paperId === p.id && (!papers.look.fileId || (at?.file.id === papers.look.fileId && at.page === papers.look.page))
      ? papers.look
      : null,
  );

  let width = $state(0);
  let panel = $state<HTMLElement>();
  let sheet = $state<HTMLElement>();
  // Pointed at a fact or an answer, the page comes back into view. Only the
  // panel scrolls: the screen behind it stays where it is.
  $effect(() => {
    if (look) untrack(() => {
      if (panel && sheet && sheet.offsetTop < panel.scrollTop) {
        panel.scrollTo({ top: Math.max(0, sheet.offsetTop - 18), behavior: "smooth" });
      }
    });
  });
  let copied = $state(false);
  let deleting = $state(false);

  function copy(value: string) {
    void navigator.clipboard?.writeText(value).catch(() => {});
    copied = true;
    setTimeout(() => (copied = false), 1200);
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.defaultPrevented || papers.form) return;
    const typing = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement;
    if (event.key === "Escape") {
      event.preventDefault();
      if (deleting) deleting = false;
      else onclose();
    } else if (!typing && event.key === "ArrowRight" && papers.page < pages.length - 1) papers.page++;
    else if (!typing && event.key === "ArrowLeft" && papers.page > 0) papers.page--;
  }
</script>

<svelte:window {onkeydown} />

<aside class="panel" aria-label={p.title} bind:this={panel} in:fly={{ x: 24, duration: 220, easing: cubicOut }}>
  <header>
    <span class="label">{kindOne(p.kind)}{p.forWhom ? ` · ${p.forWhom}` : ""}</span>
    <button class="btn icon close" aria-label="Close" title="Close" onclick={onclose}><Icon name="close" size={14} /></button>
  </header>
  <div class="title">
    <h2>{p.title}</h2>
    {#if p.issuer || p.dated}<p class="from">{[p.issuer, p.dated && shortDate(p.dated)].filter(Boolean).join(" · ")}</p>{/if}
    {#if p.summary}<p class="summary">{p.summary}</p>{/if}
  </div>

  {#if at}
    <div class="sheet" bind:clientWidth={width} bind:this={sheet}>
      {#if width > 0}
        <PageView
          {at}
          {width}
          find={look ? look.find : findWords(papers.query)}
          phrase={look?.phrase ?? ""}
          spot={look?.spot ?? null}
          onlit={(top) => sheet?.scrollTo({ top: top - 60, behavior: "smooth" })}
        />
      {/if}
    </div>
    {#if pages.length > 1}
      <div class="flip mono">
        <button class="btn icon" aria-label="Page before" disabled={papers.page === 0} onclick={() => papers.page--}>
          <span class="turned"><Icon name="chevron" size={14} /></span>
        </button>
        <span>{papers.page + 1} / {pages.length}</span>
        <button class="btn icon" aria-label="Next page" disabled={papers.page >= pages.length - 1} onclick={() => papers.page++}>
          <Icon name="chevron" size={14} />
        </button>
      </div>
    {/if}
    <div class="buttons">
      <button class="btn primary" onclick={() => papers.openFile(p, at.file)}><Icon name="file" size={14} />Open</button>
      <button class="btn" onclick={() => papers.showFile(p, at.file)}>Show in {words.fileManager}</button>
    </div>
  {/if}

  <dl class="facts">
    {#if p.number}
      <div class="number">
        <dt class="label">Number</dt>
        <dd>
          <span class="mono">{p.number}</span>
          <button class="copy mono" onclick={() => copy(p.number ?? "")}>{copied ? "COPIED" : "COPY"}</button>
        </dd>
      </div>
    {/if}
    {#if p.ends && days != null}
      <div>
        <dt class="label">Ends</dt>
        <dd>
          {shortDate(p.ends)} <span class="mono when" class:soon={days >= 0 && days <= 90} class:gone={days < 0}>{when(days)}</span>
          {#if p.renewalId}
            <a class="link small" href={paths.renewals(p.renewalId)}><Icon name="bell" size={12} />In Renewals, reminds you</a>
          {:else}
            <button class="link small plain" onclick={() => papers.remind(p)}><Icon name="bell" size={12} />Remind me before it ends</button>
          {/if}
        </dd>
      </div>
    {/if}
    <div>
      <dt class="label">Original</dt>
      <dd>
        {#if kept && p.placeId}
          <a class="link" href={paths.items(p.placeId)}><Icon name="pin" size={13} />{kept}</a>
        {:else}
          <span class="faint">{p.keptNote ? "" : "Only this file"}</span>
        {/if}
        {#if p.keptNote}<span class="note-line">{p.keptNote}</span>{/if}
      </dd>
    </div>
    {#if p.itemId && p.itemName}
      <div><dt class="label">For</dt><dd><a class="link" href={paths.item(p.itemId)}>{p.itemName}</a></dd></div>
    {/if}
  </dl>

  <PaperFacts paper={p} />

  {#if p.note}<p class="note">{p.note}</p>{/if}

  <section class="files" aria-label="Files">
    <span class="label">Files</span>
    <FileList
      {files}
      onopen={(file) => papers.openFile(p, file)}
      onremove={(file) => papers.removeFile(p, file)}
      onadd={() => papers.addFiles(p)}
      adding={papers.adding === p.id}
      addText="Add pages"
    />
  </section>

  <footer>
    {#if deleting}
      <span class="ask">Delete {p.title} and its files from your library?</span>
      <button class="btn" onclick={() => (deleting = false)}>Keep it</button>
      <button class="btn danger" onclick={() => papers.remove(p)}>Delete</button>
    {:else}
      <button class="btn" onclick={() => (papers.form = { editing: p, files: [] })}>Edit</button>
      <button class="btn" onclick={() => (deleting = true)}>Delete…</button>
    {/if}
  </footer>
</aside>

<style>
  .panel {
    position: sticky;
    top: 0;
    display: flex;
    flex-direction: column;
    gap: 14px;
    width: 400px;
    max-height: calc(100vh - 170px);
    padding: 18px 20px 20px;
    border-radius: var(--radius-l);
    background: var(--surface-2);
    overflow-y: auto;
  }

  header {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .close {
    margin-left: auto;
    width: 30px;
    height: 30px;
  }

  h2 {
    font-size: 22px;
    font-weight: 500;
    color: var(--text-strong);
    overflow-wrap: anywhere;
  }

  .from {
    margin-top: 2px;
    font-size: 13px;
    color: var(--muted);
  }

  .summary {
    margin-top: 8px;
    font-size: 13.5px;
    line-height: 1.5;
    color: var(--text-2);
  }

  /* The page scrolls in its own frame, so what's known about it stays in view. */
  .sheet {
    flex: none;
    min-width: 0;
    max-height: 52vh;
    overflow-y: auto;
    border-radius: var(--radius-s);
    scrollbar-width: thin;
  }

  .flip {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 12px;
    margin-top: -4px;
    font-size: 12px;
    color: var(--muted);
  }

  .turned {
    display: flex;
    rotate: 180deg;
  }

  .buttons,
  footer {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .panel .btn:not(.primary):not(.danger) {
    background: var(--surface-3);
  }

  .panel .btn:not(.primary):not(.danger):hover:not(:disabled) {
    background: var(--surface-4);
  }

  .facts {
    display: grid;
    gap: 2px;
    margin: 0;
    border-radius: var(--radius);
    overflow: hidden;
  }

  .facts div {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 10px 12px;
    background: var(--surface-1);
  }

  dd {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 8px;
    margin: 0;
    font-size: 13px;
  }

  .number dd .mono {
    font-size: 14px;
    color: var(--text-strong);
  }

  .copy {
    margin-left: auto;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--faint);
    font-size: 10px;
    letter-spacing: var(--caps);
  }

  .copy:hover {
    color: var(--accent);
  }

  .when {
    font-size: 12px;
    color: var(--muted);
  }

  .when.soon {
    color: var(--accent);
  }

  .when.gone {
    color: var(--danger);
  }

  .link {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--accent);
  }

  .small {
    flex-basis: 100%;
    font-size: 12px;
  }

  .plain {
    padding: 0;
    border: 0;
    background: transparent;
  }

  .note-line {
    flex-basis: 100%;
    font-size: 12px;
    color: var(--muted);
  }

  .faint {
    color: var(--faint);
  }

  .note {
    font-size: 13px;
    line-height: 1.5;
    color: var(--muted);
    white-space: pre-line;
  }

  .files {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .files :global(.file:not(.add-file)) {
    background: var(--surface-1);
  }

  footer {
    margin-top: auto;
    padding-top: 4px;
  }

  .ask {
    flex-basis: 100%;
    font-size: 13px;
    color: var(--text-2);
  }
</style>
