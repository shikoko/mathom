<script lang="ts">
  import { paths, router } from "../router.svelte";
  import Icon, { type IconName } from "./Icon.svelte";

  const tabs: { label: string; href: string; icon: IconName; screens: string[] }[] = [
    { label: "Home", href: paths.home(), icon: "home", screens: ["home", "places"] },
    { label: "Items", href: paths.items(), icon: "list", screens: ["items", "item", "add", "edit"] },
    { label: "Search", href: paths.search(), icon: "search", screens: ["search"] },
    { label: "Renewals", href: paths.renewals(), icon: "bell", screens: ["renewals"] },
  ];
</script>

<nav aria-label="Main">
  {#each tabs as tab}
    {@const current = tab.screens.includes(router.current.name)}
    <a href={tab.href} aria-current={current ? "page" : undefined}>
      <Icon name={tab.icon} />
      {tab.label}
    </a>
  {/each}
</nav>

<style>
  nav {
    /* Stays put while the screen above it changes (see app.css). */
    view-transition-name: dock;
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
  }

  a:hover {
    background: var(--surface-3);
  }

  a[aria-current="page"] {
    background: var(--surface-4);
    color: var(--text-strong);
  }

  a[aria-current="page"]::before {
    content: "";
    position: absolute;
    top: 0;
    left: 16px;
    right: 16px;
    height: 2px;
    border-radius: 1px;
    background: var(--accent);
  }
</style>
