<script lang="ts">
  // Papers: passports, leases, policies, certificates, manuals and receipts,
  // one to a line, with a box to find words inside them, or to ask the
  // assistant a question about them. Picking one opens it beside the list
  // on its pages; its address says which, so Search and an item's page can
  // open one, on the page where words were found.
  import { onMount, untrack } from "svelte";
  import type { Paper, PaperFound } from "../api";
  import { assistant } from "../assistant/assistant.svelte";
  import Icon from "../components/Icon.svelte";
  import { plural } from "../format";
  import { drawn } from "../motion";
  import { paths, replaceQuietly } from "../router.svelte";
  import { renewals } from "../renewals/state.svelte";
  import AnswerCard from "./AnswerCard.svelte";
  import { isQuestion, KINDS } from "./model";
  import Panel from "./Panel.svelte";
  import PaperForm from "./PaperForm.svelte";
  import Register from "./Register.svelte";
  import { papers } from "./state.svelte";

  let {
    id = null,
    query = "",
    fileId = null,
    page = null,
  }: { id?: string | null; query?: string; fileId?: string | null; page?: number | null } = $props();

  onMount(() => {
    renewals.start();
    papers.start();
    const [q, at] = untrack(() => [query, { id, fileId, page }] as const);
    papers.find(q, 0);
    const open = () => papers.show(at.id, at.fileId, at.page);
    if (papers.list) {
      open();
      drawn();
    } else void papers.load().then(() => (open(), drawn()));
  });

  const opened = $derived(papers.byId(papers.open));
  const found = $derived(papers.found ? new Map(papers.found.map((f): [string, PaperFound] => [f.paperId, f])) : null);
  const rows = $derived.by((): Paper[] => {
    const all = papers.list ?? [];
    const kept = (p: Paper) => !papers.kind || p.kind === papers.kind;
    // A question no paper has all the words of is still answered from them all.
    if (!found || !papers.found || (asked && !papers.found.length)) return all.filter(kept);
    return papers.found.map((f) => papers.byId(f.paperId)).filter((p): p is Paper => !!p && kept(p));
  });
  const originals = $derived((papers.list ?? []).filter((p) => p.placeId).length);
  const asked = $derived(isQuestion(papers.query));

  function onkeydown(event: KeyboardEvent) {
    if (event.key === "Enter" && asked && assistant.settings?.on) {
      event.preventDefault();
      void papers.ask(papers.query);
    }
  }

  function show(p: Paper | null) {
    papers.show(p?.id ?? null);
  }

  $effect(() => {
    // The address follows the open paper, so coming back keeps it.
    replaceQuietly(paths.papers(papers.open));
  });
</script>

<div class="screen">
  <div class="head">
    <div>
      <h1>Papers</h1>
      {#if papers.list?.length}
        <p class="muted">{plural(papers.list.length, "paper")} · {plural(originals, "original")} kept at home</p>
      {/if}
    </div>
    <div class="actions">
      {#if papers.list?.length}
        <label class="find">
          <Icon name="search" size={16} />
          <input
            placeholder={assistant.settings?.on ? "Find words, or ask a question" : "Find words in your papers"}
            aria-label="Find words in your papers"
            value={papers.query}
            oninput={(e) => papers.find(e.currentTarget.value)}
            {onkeydown}
            spellcheck="false"
          />
          {#if papers.query}
            <button class="clear" aria-label="Clear" onclick={() => papers.find("")}><Icon name="close" size={14} /></button>
          {/if}
        </label>
      {/if}
      <button class="btn primary" onclick={() => papers.pickAndAdd()}><Icon name="plus" size={15} />Add</button>
    </div>
  </div>

  {#if papers.list && papers.list.length === 0}
    <div class="empty card">
      <p class="lead">No papers yet.</p>
      <p class="muted">
        Add a passport, a lease, a policy or a manual as a PDF or a photo of each page. MATHOM keeps a copy, reads the words on
        it so you can find them, and remembers where the original is kept.
      </p>
      <button class="btn primary" onclick={() => papers.pickAndAdd()}><Icon name="plus" size={15} />Add a paper</button>
    </div>
  {:else if papers.list}
    <div class="chips" role="group" aria-label="Show">
      <button class="chip" aria-pressed={papers.kind === null} onclick={() => (papers.kind = null)}>
        All<span class="mono count">{papers.list.length}</span>
      </button>
      {#each KINDS as k (k.id)}
        {@const n = papers.list.filter((p) => p.kind === k.id).length}
        {#if n}
          <button class="chip" aria-pressed={papers.kind === k.id} onclick={() => (papers.kind = papers.kind === k.id ? null : k.id)}>
            {k.name}<span class="mono count">{n}</span>
          </button>
        {/if}
      {/each}
    </div>

    <AnswerCard />

    <div class="stage" class:with-panel={!!opened}>
      {#if rows.length}
        <Register {rows} found={asked && !papers.found?.length ? null : found} />
      {:else if papers.query.trim() && papers.found && !asked}
        <p class="nothing muted">No paper has “{papers.query.trim()}” in it.</p>
      {:else}
        <div></div>
      {/if}
      {#if opened}
        {#key opened.id}
          <Panel paper={opened} onclose={() => show(null)} />
        {/key}
      {/if}
    </div>
  {/if}
</div>

{#if papers.form}
  <PaperForm
    editing={papers.form.editing}
    files={papers.form.files}
    itemId={papers.form.itemId ?? null}
    onclose={() => (papers.form = null)}
    onsaved={(p) => {
      papers.form = null;
      papers.kind = null;
      show(p);
    }}
  />
{/if}

<style>
  .screen {
    display: flex;
    flex-direction: column;
    gap: 18px;
    padding: 20px 24px 8px;
  }

  .head {
    display: flex;
    flex-wrap: wrap;
    gap: 16px;
    justify-content: space-between;
    align-items: flex-end;
  }

  h1 {
    font-size: 30px;
    font-weight: 600;
    letter-spacing: -0.02em;
  }

  .head p {
    margin-top: 6px;
    font-size: 14px;
  }

  .actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .find {
    display: flex;
    align-items: center;
    gap: 10px;
    width: min(420px, 42vw);
    height: 38px;
    padding: 0 12px;
    border-radius: var(--radius);
    background: var(--surface-2);
    color: var(--muted);
  }

  .find:focus-within {
    background: var(--surface-3);
  }

  .find input {
    flex: 1;
    min-width: 0;
    border: 0;
    background: transparent;
    color: var(--text-strong);
    font-size: 14px;
    outline: none;
  }

  .clear {
    display: grid;
    place-items: center;
    padding: 2px;
    border: 0;
    background: transparent;
    color: var(--muted);
  }

  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .count {
    font-size: 11px;
    color: var(--faint);
  }

  .stage {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-items: start;
    gap: 14px;
  }

  .stage.with-panel {
    grid-template-columns: minmax(0, 1fr) auto;
  }

  .nothing {
    padding: 20px 4px;
    font-size: 14px;
  }

  .empty {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
    max-width: 560px;
    padding: 22px;
  }

  .empty .lead {
    font-size: 16px;
    font-weight: 500;
    color: var(--text-strong);
  }

  .empty .muted {
    font-size: 14px;
    line-height: 1.5;
  }
</style>
