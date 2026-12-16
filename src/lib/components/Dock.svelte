<script lang="ts">
  import { paths, router } from "../router.svelte";
  import Icon, { type IconName } from "./Icon.svelte";
  import { renewals } from "../renewals/state.svelte";

  const tabs: { label: string; href: string; icon: IconName; screens: string[] }[] = [
    { label: "Home", href: paths.home(), icon: "home", screens: ["home", "places"] },
    { label: "Items", href: paths.items(), icon: "list", screens: ["items", "item", "add", "edit"] },
    { label: "Papers", href: paths.papers(), icon: "papers", screens: ["papers"] },
    { label: "Renewals", href: paths.renewals(), icon: "bell", screens: ["renewals"] },
    { label: "Search", href: paths.search(), icon: "search", screens: ["search"] },
  ];

  let links: HTMLAnchorElement[] = $state([]);
  /** Where the selection sits: over the current tab. */
  let selection = $state<{ x: number; y: number; w: number; h: number } | null>(null);
  /** Off until the first placing, so the selection doesn't slide in on start. */
  let sliding = $state(false);

  const current = $derived(tabs.findIndex((tab) => tab.screens.includes(router.current.name)));

  function place() {
    const link = links[current];
    selection = link ? { x: link.offsetLeft, y: link.offsetTop, w: link.offsetWidth, h: link.offsetHeight } : null;
  }

  // Follow the current tab.
  $effect(place);

  // The tabs only take their final widths once the fonts are in.
  $effect(() => {
    void document.fonts.ready.then(() => {
      place();
      requestAnimationFrame(() => (sliding = true));
    });
  });
</script>

<nav aria-label="Main">
  {#if selection}
    <span
      class="selection"
      class:sliding
      style:transform="translate({selection.x}px, {selection.y}px)"
      style:width="{selection.w}px"
      style:height="{selection.h}px"
      aria-hidden="true"
    >
      <i class="nw"></i><i class="ne"></i><i class="sw"></i><i class="se"></i>
    </span>
  {/if}
  {#each tabs as tab, i}
    <a href={tab.href} aria-current={i === current ? "page" : undefined} bind:this={links[i]}>
      <Icon name={tab.icon} />
      {tab.label}
      {#if tab.icon === "bell" && renewals.needing.length}
        <span class="count mono" title="{renewals.needing.length} need you">{renewals.needing.length}</span>
      {/if}
    </a>
  {/each}
</nav>

<style>
  nav {
    /* Stays put while the screen above it changes (see transitions.css). */
    view-transition-name: dock;
    position: relative;
    align-self: center;
    display: flex;
    gap: 4px;
    margin: 12px 0 16px;
    padding: 6px;
    border-radius: var(--radius-l);
    background: var(--surface-2);
  }

  a {
    position: relative;
    display: flex;
    align-items: center;
    gap: 8px;
    height: 44px;
    padding: 0 16px;
    border-radius: var(--radius);
    color: var(--muted);
    font-size: 13px;
    font-weight: 500;
    transition: color 160ms ease;
  }

  a:hover {
    color: var(--text-2);
  }

  a[aria-current="page"] {
    color: var(--text-strong);
  }

  /* How many renewals need you, beside the tab's name. */
  .count {
    min-width: 18px;
    height: 18px;
    padding: 0 5px;
    border-radius: var(--radius-s);
    background: var(--accent-floor);
    color: var(--accent);
    font-size: 11px;
    line-height: 18px;
    text-align: center;
  }

  /* One fill that slides to the tab you pick, bracketed at its corners by
     LED dots like the plan editor's resize handles: three dots along each
     side of every corner. The dots are marks of their own, so the fill's
     rounded corners never clip them. */
  .selection {
    position: absolute;
    top: 0;
    left: 0;
    border-radius: var(--radius);
    background: var(--surface-3);
  }

  .selection.sliding {
    transition:
      transform 320ms cubic-bezier(0.2, 0.8, 0.2, 1),
      width 320ms cubic-bezier(0.2, 0.8, 0.2, 1);
  }

  .selection i {
    position: absolute;
    width: 13px;
    height: 13px;
  }

  .selection i::before,
  .selection i::after {
    content: "";
    position: absolute;
    left: 0;
    top: 0;
    width: 13px;
    height: 3px;
    background: repeating-linear-gradient(90deg, var(--accent) 0 3px, transparent 3px 5px);
  }

  .selection i::after {
    width: 3px;
    height: 13px;
    background: repeating-linear-gradient(180deg, var(--accent) 0 3px, transparent 3px 5px);
  }

  /* The L is drawn for the top left; the others mirror it. */
  .nw {
    top: 0;
    left: 0;
  }

  .ne {
    top: 0;
    right: 0;
    transform: scaleX(-1);
  }

  .sw {
    bottom: 0;
    left: 0;
    transform: scaleY(-1);
  }

  .se {
    bottom: 0;
    right: 0;
    transform: scale(-1, -1);
  }
</style>
