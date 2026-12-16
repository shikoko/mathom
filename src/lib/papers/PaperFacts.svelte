<script lang="ts">
  // What the assistant read off a paper: the facts worth having to hand,
  // each one to copy or to see where it is on its page, and which model
  // read it. Before it has, and while the assistant is on, a button to have
  // it read; while it reads, a line that says so.
  import type { Paper, PaperFact } from "../api";
  import { anyModelName } from "../assistant/catalogue";
  import { assistant } from "../assistant/assistant.svelte";
  import Icon from "../components/Icon.svelte";
  import { isPicture, pagesOf } from "./model";
  import { papers } from "./state.svelte";

  let { paper: p }: { paper: Paper } = $props();

  let copied = $state<number | null>(null);
  const reading = $derived(papers.assisting === p.id);
  const on = $derived(!!assistant.settings?.on);
  const pageCount = $derived(pagesOf(p).length);
  const photos = $derived(p.files.some(isPicture));
  const looking = (fact: PaperFact) =>
    papers.look?.paperId === p.id && papers.look.fileId === fact.fileId && papers.look.page === fact.page && (papers.look.spot === fact.spot || papers.look.find === fact.value);

  function copy(n: number, value: string) {
    void navigator.clipboard?.writeText(value).catch(() => {});
    copied = n;
    setTimeout(() => copied === n && (copied = null), 1200);
  }
</script>

{#if p.facts.length}
  <section class="facts" aria-label="Facts">
    <span class="label">Facts</span>
    <ul>
      {#each p.facts as fact, n (n)}
        <li>
          <button
            class="fact"
            class:looking={looking(fact)}
            disabled={!fact.fileId}
            title={fact.fileId ? "Show it on the page" : undefined}
            onclick={() => papers.showFact(p, fact)}
          >
            <span class="name">{fact.label}</span>
            <span class="value">{fact.value}</span>
          </button>
          <button class="copy mono" aria-label="Copy {fact.label}" onclick={() => copy(n, fact.value)}>{copied === n ? "COPIED" : "COPY"}</button>
        </li>
      {/each}
    </ul>
  </section>
{/if}

<div class="read" aria-live="polite">
  {#if reading}
    <span class="reading mono">READING {pageCount} {pageCount === 1 ? "PAGE" : "PAGES"}<span class="dots"><i>.</i><i>.</i><i>.</i></span></span>
  {:else if p.readWith}
    <span class="faint">Read by {anyModelName(p.readWith)}</span>
    {#if on}<button class="link small plain" disabled={!!papers.assisting} onclick={() => papers.readWith(p)}>Read again</button>{/if}
  {:else if on}
    <button class="btn" disabled={!!papers.assisting} onclick={() => papers.readWith(p)}><Icon name="scan" size={14} />Have the assistant read it</button>
    <span class="faint small">It fills in what's missing and picks out the facts{photos ? ", and reads the words on its photos" : ""}.</span>
  {/if}
</div>

<style>
  .facts {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  ul {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .fact {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: baseline;
    gap: 10px;
    padding: 7px 10px;
    border: 0;
    border-radius: var(--radius-s);
    background: var(--surface-1);
    color: var(--text);
    font: inherit;
    text-align: left;
  }

  .fact:not(:disabled):hover {
    background: var(--surface-3);
  }

  .fact.looking {
    box-shadow: inset 0 0 0 1px var(--accent);
  }

  .name {
    flex: none;
    width: 38%;
    font-size: 12px;
    color: var(--muted);
  }

  .value {
    min-width: 0;
    font-size: 13.5px;
    color: var(--text-strong);
    overflow-wrap: anywhere;
  }

  .copy {
    flex: none;
    padding: 4px 6px;
    border: 0;
    border-radius: var(--radius-s);
    background: transparent;
    color: var(--muted);
    font-size: 10.5px;
    letter-spacing: var(--caps);
  }

  .copy:hover {
    color: var(--accent);
  }

  .read {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 10px;
    font-size: 12.5px;
  }

  .small {
    font-size: 12px;
    line-height: 1.4;
  }

  .read .btn {
    background: var(--surface-3);
  }

  .read .btn:hover:not(:disabled) {
    background: var(--surface-4);
  }

  .link {
    color: var(--accent);
  }

  .plain {
    padding: 0;
    border: 0;
    background: transparent;
  }

  .reading {
    font-size: 11.5px;
    letter-spacing: var(--caps);
    color: var(--accent);
  }

  .dots i {
    font-style: normal;
    animation: blink 1s infinite;
  }

  .dots i:nth-child(2) {
    animation-delay: 0.2s;
  }

  .dots i:nth-child(3) {
    animation-delay: 0.4s;
  }

  @keyframes blink {
    50% {
      opacity: 0.2;
    }
  }
</style>
