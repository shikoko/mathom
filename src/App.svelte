<script lang="ts">
  import { api } from "./lib/api";
  import { app } from "./lib/app.svelte";
  import Dock from "./lib/components/Dock.svelte";
  import ItemEditor from "./lib/components/ItemEditor.svelte";
  import Toasts from "./lib/components/Toasts.svelte";
  import TopBar from "./lib/components/TopBar.svelte";
  import { go, paths, router } from "./lib/router.svelte";
  import Home from "./lib/screens/Home.svelte";
  import ItemDetail from "./lib/screens/ItemDetail.svelte";
  import Items from "./lib/screens/Items.svelte";
  import Places from "./lib/screens/Places.svelte";
  import Renewals from "./lib/screens/Renewals.svelte";
  import Search from "./lib/screens/Search.svelte";

  let currency = $state("EUR");
  let main: HTMLElement;

  $effect(() => {
    void app.version;
    api.overview().then((o) => (currency = o.currency), app.fail);
  });

  // Start each screen at the top.
  $effect(() => {
    void router.current;
    main?.scrollTo({ top: 0 });
  });

  /** A sensible place for a new item, from what's on screen. */
  function addItem() {
    const route = router.current;
    app.edit(null, route.name === "items" ? route.placeId : route.name === "home" ? app.homeRoom : null);
  }

  function typing(target: EventTarget | null) {
    const el = target as HTMLElement | null;
    return !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
  }

  function onkeydown(event: KeyboardEvent) {
    if (app.editor.open) return;
    const mod = event.metaKey || event.ctrlKey;
    if ((event.key === "/" && !typing(event.target)) || (mod && event.key.toLowerCase() === "k")) {
      event.preventDefault();
      if (router.current.name !== "search") go(paths.search());
    } else if (mod && event.key.toLowerCase() === "n") {
      event.preventDefault();
      addItem();
    }
  }
</script>

<svelte:window {onkeydown} />

<div class="app">
  <TopBar onAdd={addItem} />
  <main bind:this={main}>
    {#key router.current}
      {@const route = router.current}
      {#if route.name === "home"}
        <Home />
      {:else if route.name === "items"}
        <Items placeId={route.placeId} />
      {:else if route.name === "item"}
        <ItemDetail id={route.id} />
      {:else if route.name === "search"}
        <Search query={route.query} />
      {:else if route.name === "places"}
        <Places />
      {:else}
        <Renewals />
      {/if}
    {/key}
  </main>
  <Dock />
</div>

{#if app.editor.open}
  <ItemEditor item={app.editor.item} placeId={app.editor.placeId} {currency} />
{/if}
<Toasts />

<style>
  .app {
    height: 100%;
    display: flex;
    flex-direction: column;
  }

  main {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow-y: auto;
  }
</style>
