<script lang="ts">
  // Every paper on one line, like the renewals board, with the numbers you
  // look papers up for in their own column. While words are looked for,
  // only the papers that have them show, best first, with where under each;
  // picking one of those opens the paper on that page.
  import type { Paper, PaperFound, PaperHit } from "../api";
  import { daysUntil, shortDate } from "../format";
  import { shortSpan, SOON_DAYS } from "../renewals/model";
  import HitLine from "./HitLine.svelte";
  import { keptIn, kindOne, pageIndex } from "./model";
  import { papers } from "./state.svelte";

  let { rows, found }: { rows: Paper[]; found: Map<string, PaperFound> | null } = $props();

  const pageOf = (p: Paper, hit: PaperHit) => (hit.page == null ? null : pageIndex(p, hit.fileId, hit.page) + 1);

  function open(p: Paper, hit: PaperHit | null = null) {
    if (papers.open === p.id && !hit) papers.show(null);
    else papers.show(p.id, hit?.fileId ?? null, hit?.page ?? null);
  }

  const kept = (p: Paper) =>
    keptIn(p.placePath) ?? (p.keptNote ? p.keptNote : p.itemName ? `With the ${p.itemName}` : null);
</script>

<div class="table">
  <div class="th label" aria-hidden="true">
    <span>Paper</span><span>Kind</span><span>Number</span>
    <span class="date">Dated</span><span>Ends</span>
    <span class="kept">Original</span>
  </div>
  <div class="rows">
    {#each rows as p (p.id)}
      {@const hits = found?.get(p.id)}
      {@const days = p.ends ? daysUntil(p.ends) : null}
      <div class="tr" class:on={papers.open === p.id} class:lit={papers.lit === p.id}>
        <button class="line" onclick={() => open(p, hits?.hits.find((h) => h.page != null) ?? null)}>
          <span class="what">
            <span class="name one-line">{p.title}</span>
            <span class="sub one-line">{[p.issuer, p.forWhom].filter(Boolean).join(" · ")}</span>
          </span>
          <span class="kind mono">{kindOne(p.kind).toUpperCase()}</span>
          <span class="num mono one-line">{p.number ?? "—"}</span>
          <span class="date mono">{p.dated ? shortDate(p.dated).toUpperCase() : "—"}</span>
          <span class="ends mono" class:soon={days != null && days >= 0 && days <= SOON_DAYS} class:gone={days != null && days < 0}>
            {#if p.ends && days != null}{shortDate(p.ends).toUpperCase()}<small>{days < 0 ? "ENDED" : shortSpan(days)}</small>{:else}—{/if}
          </span>
          <span class="kept" class:none={!kept(p)}>
            <span class="one-line">{kept(p) ?? "Only the file"}</span>
            {#if p.keptNote && p.placeId}<span class="sub one-line">{p.keptNote}</span>{/if}
          </span>
        </button>
        {#if hits?.hits.length}
          <div class="hits">
            {#each hits.hits as hit, i (i)}
              <button class="hit" onclick={() => open(p, hit)}><HitLine {hit} page={pageOf(p, hit)} /></button>
            {/each}
            {#if hits.morePages}<span class="more mono">+{hits.morePages} MORE {hits.morePages === 1 ? "PAGE" : "PAGES"}</span>{/if}
          </div>
        {/if}
      </div>
    {/each}
  </div>
</div>

<style>
  .table {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .th,
  .line {
    display: grid;
    grid-template-columns: minmax(180px, 1.6fr) 84px minmax(110px, 1fr) 100px 112px minmax(140px, 1.1fr);
    align-items: center;
    gap: 14px;
    padding: 0 18px;
  }

  :global(.with-panel) .th,
  :global(.with-panel) .line {
    grid-template-columns: minmax(160px, 1.6fr) 80px minmax(100px, 1fr) 108px;
  }

  :global(.with-panel) .date,
  :global(.with-panel) .kept {
    display: none;
  }

  .th {
    height: 32px;
  }

  .rows {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .tr {
    background: var(--surface-1);
  }

  .tr:first-child {
    border-radius: var(--radius) var(--radius) 0 0;
  }

  .tr:last-child {
    border-radius: 0 0 var(--radius) var(--radius);
  }

  .tr:hover,
  .tr.on {
    background: var(--surface-3);
  }

  .tr.lit {
    animation: lit 2.4s ease-out;
  }

  @keyframes lit {
    0%,
    40% {
      background: var(--accent-floor);
    }
  }

  .line {
    width: 100%;
    min-height: 52px;
    padding-top: 7px;
    padding-bottom: 7px;
    border: 0;
    background: transparent;
    color: var(--text);
    text-align: left;
    font-size: 13px;
  }

  .what {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .name {
    font-size: 14px;
    font-weight: 500;
    color: var(--text-strong);
  }

  .sub {
    font-size: 12px;
    color: var(--faint);
  }

  .kind,
  .date {
    font-size: 11px;
    letter-spacing: var(--caps);
    color: var(--muted);
  }

  .num {
    font-size: 12.5px;
    color: var(--text-2);
  }

  .ends {
    display: flex;
    flex-direction: column;
    font-size: 11px;
    letter-spacing: var(--caps);
    color: var(--text-2);
  }

  .ends small {
    font-size: 10.5px;
    color: var(--faint);
  }

  .ends.soon,
  .ends.soon small {
    color: var(--accent);
  }

  .ends.gone small {
    color: var(--danger);
  }

  .kept {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .kept.none {
    color: var(--faint);
  }

  .hits {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 0 18px 10px;
  }

  .hit {
    display: block;
    width: 100%;
    padding: 3px 6px;
    margin-left: -6px;
    border: 0;
    border-radius: var(--radius-s);
    background: transparent;
    text-align: left;
  }

  .hit:hover {
    background: var(--surface-4);
  }

  .more {
    padding-left: 36px;
    font-size: 10px;
    letter-spacing: var(--caps);
    color: var(--faint);
  }
</style>
