<script lang="ts">
  // Papers in Search: the ones with every word in them, best first, with
  // the first place on their pages the words are and where the original is
  // kept, so the house lights up there too. Picking one opens it on Papers,
  // on that page, with the words lit.
  import { api, type Crumb, type PaperFound } from "../api";
  import { app } from "../app.svelte";
  import { placeLabel } from "../format";
  import { paths } from "../router.svelte";
  import { words } from "../search-words";
  import HitLine from "./HitLine.svelte";
  import { kindOne, pageIndex } from "./model";
  import { papers } from "./state.svelte";

  let {
    query,
    show,
    places = $bindable([]),
  }: {
    query: string;
    /** Whether papers are among what's shown. */
    show: boolean;
    /** Where the originals of the papers found are kept, one path each, for the house. */
    places?: Crumb[][];
  } = $props();

  let found = $state<PaperFound[]>([]);

  $effect(() => papers.start());

  let latest = 0;
  $effect(() => {
    void app.version;
    const q = query;
    const ticket = ++latest;
    if (!show || !words(q).length) {
      found = [];
      return;
    }
    const timer = setTimeout(() => {
      api.findInPapers(q).then((f) => {
        if (ticket === latest) found = f;
      }, app.fail);
    }, 80);
    return () => clearTimeout(timer);
  });

  const shown = $derived(
    found.flatMap((f) => {
      const p = papers.byId(f.paperId);
      return p ? [{ p, hit: f.hits.find((h) => h.page != null) ?? f.hits[0] ?? null }] : [];
    }),
  );

  $effect(() => {
    places = shown.map(({ p }) => p.placePath);
  });
</script>

{#if shown.length}
  <div class="group">
    <h2 class="label">Papers</h2>
    {#each shown as { p, hit } (p.id)}
      <a class="result" href={paths.papers(p.id, { query, fileId: hit?.fileId, page: hit?.page })}>
        <span class="kind mono">{kindOne(p.kind).slice(0, 3).toUpperCase()}</span>
        <span class="text">
          <span class="name">{p.title}</span>
          {#if hit}
            <HitLine {hit} page={hit.page == null ? null : pageIndex(p, hit.fileId, hit.page) + 1} />
          {:else}
            <span class="sub">{p.placePath.length ? `Original in ${placeLabel(p.placePath)}` : kindOne(p.kind)}</span>
          {/if}
        </span>
      </a>
    {/each}
  </div>
{/if}

<style>
  .group {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .group h2 {
    margin: 6px 0;
  }

  .result {
    display: flex;
    align-items: center;
    gap: 12px;
    min-height: 58px;
    padding: 8px 12px;
    border-radius: var(--radius);
    background: var(--surface-1);
  }

  .result:hover {
    background: var(--surface-3);
  }

  .kind {
    flex: none;
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    border-radius: 6px;
    background: var(--surface-3);
    font-size: 10px;
    letter-spacing: var(--caps);
    color: var(--muted);
  }

  .text {
    display: flex;
    flex-direction: column;
    gap: 2px;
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
</style>
