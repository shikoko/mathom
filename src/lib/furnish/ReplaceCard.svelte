<script lang="ts">
  // Replace… on a piece in a scanned room: a link to the shop's page (MATHOM
  // reads its photos and size) or a photo of it; the 3D maker makes a model,
  // which stands where the piece is, faced and sized like it. The room's scan
  // keeps the old one, to put back.
  import { onMount } from "svelte";
  import { api, type MakerSettings } from "../api";
  import { app } from "../app.svelte";
  import Icon from "../components/Icon.svelte";
  import { paths } from "../router.svelte";
  import { replacer, TRIPO, type Fit } from "./replace.svelte";

  let { fit, onscan }: { fit: () => Fit | null; onscan?: (pin: string) => void } = $props();

  const r = $derived(replacer.now);
  let link = $state("");
  let maker = $state<MakerSettings | null>(null);

  onMount(() => {
    api.maker().then((s) => (maker = s), () => {});
  });

  const cm = (m: number | null | undefined) => (m ? `${Math.round(m * 100)}` : "?");
  const size = $derived.by(() => {
    const s = r?.page?.size;
    return s && (s.width || s.depth || s.height) ? `${cm(s.width)} × ${cm(s.depth)} × ${cm(s.height)} cm` : null;
  });
  const doing = $derived.by(() => {
    const p = r?.progress;
    if (!p) return "";
    if (p.step === "sending") return "Sending the photo to Tripo";
    if (p.step === "waiting") return "Waiting its turn at Tripo";
    if (p.step === "making") return `Making it in 3D, ${p.progress}%`;
    return "Fetching the model and fitting it in";
  });
  const shown = (path: string) => api.fileUrl(path);
  const open = (url: string) => api.openLink(url).catch(app.fail);
</script>

{#if r}
  <aside class="card" aria-label="Replace the {r.name}">
    <header>
      <span class="label">Replace · {r.name}</span>
      <button class="close" title="Close" aria-label="Close" onclick={() => replacer.close()}><Icon name="close" size={14} /></button>
    </header>

    {#if r.step === "ask"}
      <form class="ask" onsubmit={(e) => (e.preventDefault(), replacer.read(link))}>
        <label class="label" for="replace-link">Where it's from</label>
        <div class="row">
          <input id="replace-link" class="field" bind:value={link} placeholder="Paste the link to the shop's page" spellcheck="false" />
          <button class="btn primary" disabled={!link.trim()}>Read</button>
        </div>
      </form>
      <div class="or mono"><span>or</span></div>
      <button class="choose" onclick={() => replacer.choosePhoto()}>
        <Icon name="photo" size={20} stroke={1.4} />
        <span>Choose a photo of it</span>
      </button>
      {#if onscan}
        <button class="choose" onclick={() => onscan(r.pin)}>
          <Icon name="scan" size={20} stroke={1.4} />
          <span>Use a 3D scan of it</span>
        </button>
      {/if}
    {:else if r.step === "reading"}
      <p class="note">Reading {link.split("/")[2] ?? "the page"}<span class="dots" aria-hidden="true"></span></p>
      <div class="skeleton"></div>
    {:else if r.photo}
      <div class="found">
        <img src={shown(r.photo.path)} alt="" />
        <div class="what">
          <strong class="few-lines">{r.page?.name ?? `Your photo of the ${r.name}`}</strong>
          {#if size}<span class="mono">{size}</span>{/if}
          {#if r.page}<span class="from">From {r.page.host}</span>{/if}
        </div>
      </div>
      {#if r.page && r.page.photos.length > 1 && r.step === "found"}
        <div class="photos" role="group" aria-label="Photos on the page">
          {#each r.page.photos as p (p.path)}
            <button class="thumb" aria-pressed={r.photo.path === p.path} onclick={() => (r.photo = { path: p.path, url: p.url })}>
              <img src={shown(p.path)} alt="" />
            </button>
          {/each}
        </div>
      {/if}
    {/if}

    {#if r.step === "found"}
      <p class="note">It stands where the {r.name} is, {size ? "at the size on the page" : `the ${r.name}'s size`}. The room's scan keeps the old one.</p>
      {#if r.page?.model}
        <button class="btn primary wide" onclick={() => replacer.useShopModel(fit)}>Use the shop's 3D model</button>
      {/if}
      {#if maker?.key}
        <button class="btn wide" class:primary={!r.page?.model} onclick={() => replacer.make(fit)}>Make it in 3D</button>
        <p class="note small">
          Takes about a minute. Tripo bills your account at <button class="link" onclick={() => open(TRIPO.prices)}>their prices</button>.
        </p>
      {:else if maker}
        <p class="note small">To make it in 3D, add a Tripo key in <a href={paths.settings("assistant")}>Settings › AI assistant</a>.</p>
      {/if}
    {:else if r.step === "making"}
      <div class="meter" style:--p={(r.progress?.progress ?? 0) / 100}><span></span></div>
      <p class="note">{doing}<span class="dots" aria-hidden="true"></span> You can carry on.</p>
    {:else if r.step === "made"}
      <p class="note made">
        <Icon name="check" size={13} stroke={2.2} />
        {r.credits != null ? `Made from one photo, for ${r.credits} credits.` : `The ${r.name} is a 3D model now.`}
      </p>
      <div class="actions">
        <button class="btn primary" onclick={() => replacer.close()}>Done</button>
        {#if r.photo}<button class="btn" onclick={() => replacer.make(fit)}>Make again</button>{/if}
        <button class="btn quiet" onclick={() => replacer.putBack()}>Put the old one back</button>
      </div>
    {/if}

    {#if r.error}
      <p class="note failed">{r.error}</p>
    {/if}
  </aside>
{/if}

<style>
  .card {
    position: absolute;
    z-index: 4;
    /* Under the house's own links. */
    top: 44px;
    right: 12px;
    display: grid;
    gap: 12px;
    width: 300px;
    padding: 14px;
    border-radius: var(--radius-l);
    background: var(--surface-1);
    box-shadow: 0 12px 40px var(--shadow);
    animation: card-in 0.2s ease-out;
  }

  @keyframes card-in {
    from {
      opacity: 0;
      transform: translateY(-6px);
    }
  }

  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .close {
    display: grid;
    place-items: center;
    width: 26px;
    height: 26px;
    border: 0;
    border-radius: var(--radius-s);
    background: none;
    color: var(--muted);
  }

  .ask {
    display: grid;
    gap: 6px;
  }

  .row {
    display: flex;
    gap: 6px;
  }

  .field {
    flex: 1;
    min-width: 0;
    height: 34px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--radius);
    background: var(--surface-2);
    color: var(--text);
    font: inherit;
    font-size: 13px;
  }

  .or {
    display: flex;
    align-items: center;
    gap: 10px;
    color: var(--muted);
    font-size: 11px;
    text-transform: uppercase;
  }

  .or::before,
  .or::after {
    content: "";
    flex: 1;
    height: 1px;
    background: var(--surface-3);
  }

  .choose {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 12px 14px;
    border: 1px dashed var(--surface-4);
    border-radius: var(--radius);
    background: transparent;
    color: var(--text-2);
    font-size: 13px;
    text-align: left;
  }

  .choose:hover {
    border-color: var(--muted);
    color: var(--text);
  }

  .note {
    margin: 0;
    color: var(--text-2);
    font-size: 12px;
    line-height: 1.5;
  }

  .note.made {
    display: flex;
    gap: 6px;
    align-items: center;
  }

  .note.made :global(svg) {
    flex: none;
    color: var(--ok);
  }

  .note.small {
    color: var(--muted);
    font-size: 11px;
  }

  .note.failed {
    color: var(--danger);
  }

  .note a,
  .link {
    padding: 0;
    border: 0;
    background: none;
    color: var(--accent);
    font: inherit;
    text-decoration: underline;
    cursor: pointer;
  }

  .found {
    display: flex;
    gap: 12px;
    align-items: center;
  }

  .found img {
    flex: none;
    width: 72px;
    height: 72px;
    border-radius: var(--radius);
    background: var(--surface-2);
    object-fit: cover;
  }

  .what {
    display: grid;
    gap: 3px;
    min-width: 0;
    font-size: 13px;
  }

  .what .mono {
    color: var(--text-2);
    font-size: 11.5px;
  }

  .from {
    color: var(--muted);
    font-size: 11.5px;
  }

  .photos {
    display: flex;
    gap: 6px;
  }

  .thumb {
    width: 40px;
    height: 40px;
    padding: 0;
    border: 2px solid transparent;
    border-radius: var(--radius-s);
    background: var(--surface-2);
    overflow: hidden;
  }

  .thumb[aria-pressed="true"] {
    border-color: var(--accent);
  }

  .thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .wide {
    width: 100%;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .quiet {
    background: transparent;
    color: var(--text-2);
  }

  .skeleton {
    height: 72px;
    border-radius: var(--radius);
    background: linear-gradient(90deg, var(--surface-2), var(--surface-3), var(--surface-2));
    background-size: 200% 100%;
    animation: shimmer 1.2s linear infinite;
  }

  @keyframes shimmer {
    to {
      background-position: -200% 0;
    }
  }

  .meter {
    height: 4px;
    border-radius: 2px;
    background: var(--surface-3);
    overflow: hidden;
  }

  .meter span {
    display: block;
    width: calc(var(--p) * 100%);
    height: 100%;
    background: var(--accent);
    transition: width 0.4s ease-out;
  }

  .dots::after {
    content: "…";
  }
</style>
