<script lang="ts">
  import { onMount } from "svelte";
  import Activity from "./lib/activity/Activity.svelte";
  import ChangeToasts from "./lib/activity/ChangeToasts.svelte";
  import { activity } from "./lib/activity/state.svelte";
  import { api } from "./lib/api";
  import { app } from "./lib/app.svelte";
  import DropOverlay from "./lib/assistant/DropOverlay.svelte";
  import { inbox } from "./lib/assistant/inbox.svelte";
  import Restore from "./lib/backup/Restore.svelte";
  import { backup } from "./lib/backup/state.svelte";
  import Dock from "./lib/components/Dock.svelte";
  import Toasts from "./lib/components/Toasts.svelte";
  import DeleteAsk from "./lib/components/DeleteAsk.svelte";
  import TopBar from "./lib/components/TopBar.svelte";
  import { showCutText } from "./lib/fit";
  import { modHeld } from "./lib/platform";
  import { go, paths, router } from "./lib/router.svelte";
  import Home from "./lib/screens/Home.svelte";
  import Inbox from "./lib/screens/Inbox.svelte";
  import ItemDetail from "./lib/screens/ItemDetail.svelte";
  import ItemForm from "./lib/screens/ItemForm.svelte";
  import Items from "./lib/screens/Items.svelte";
  import Places from "./lib/screens/Places.svelte";
  import PapersScreen from "./lib/papers/PapersScreen.svelte";
  import RenewalsScreen from "./lib/renewals/RenewalsScreen.svelte";
  import { renewals } from "./lib/renewals/state.svelte";
  import Search from "./lib/screens/Search.svelte";
  import Settings from "./lib/screens/Settings.svelte";
  import ThemeMaker from "./lib/screens/ThemeMaker.svelte";
  import { updates } from "./lib/updates.svelte";
  import Vault from "./lib/vault/Vault.svelte";
  import { insideVault, vault } from "./lib/vault/state.svelte";

  let main: HTMLElement;

  // Look for new versions a little after starting, and now and then after
  // that; keep the inbox up to date and listen for photos dropped to scan;
  // keep the renewals the Dock counts up to date, and what AI apps changed;
  // say if a backup copy was just put back.
  onMount(() => {
    void updates.start();
    inbox.start();
    vault.start();
    renewals.start();
    void backup.start();
    // An AI app changed something: what's on screen loads again.
    const stop = api.onLibraryChanged(() => app.changed());
    const stopActivity = activity.start();
    const stopCut = showCutText();
    return () => {
      stop();
      stopActivity();
      stopCut();
    };
  });

  // The vault closes when you leave it.
  $effect(() => {
    if (vault.open && !insideVault(router.current)) void vault.lock();
  });

  // Start each screen at the top.
  $effect(() => {
    void router.current;
    main?.scrollTo({ top: 0 });
  });

  /** A sensible place for a new item, from what's on screen. */
  function addItem() {
    const route = router.current;
    if (route.name === "add" || route.name === "edit" || route.name === "vault-add" || route.name === "vault-edit") return;
    // Inside the open vault, a new item goes into the vault.
    if (insideVault(route) && vault.open) {
      go(paths.vaultAdd());
      return;
    }
    go(paths.add(route.name === "items" ? route.placeId : route.name === "home" ? app.homeRoom : null));
  }

  function typing(target: EventTarget | null) {
    const el = target as HTMLElement | null;
    return !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
  }

  function onkeydown(event: KeyboardEvent) {
    // Search and Add item are put away while the floor plan is being edited.
    if (app.editingPlan) return;
    const mod = modHeld(event);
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
      {:else if route.name === "add"}
        <ItemForm placeId={route.placeId} />
      {:else if route.name === "edit"}
        <ItemForm id={route.id} />
      {:else if route.name === "search"}
        <Search query={route.query} />
      {:else if route.name === "renewals"}
        <RenewalsScreen id={route.id} />
      {:else if route.name === "papers"}
        <PapersScreen id={route.id} query={route.query} fileId={route.fileId} page={route.page} />
      {:else if route.name === "settings"}
        <Settings page={route.page} />
      {:else if route.name === "activity"}
        <Activity />
      {:else if route.name === "inbox"}
        <Inbox scanId={route.scanId} />
      {:else if route.name === "theme"}
        <ThemeMaker id={route.id} from={route.from} />
      {:else if route.name === "vault"}
        <Vault move={route.move} />
      {:else if route.name === "vault-item"}
        {#if vault.open}<ItemDetail id={route.id} vault />{:else}<Vault />{/if}
      {:else if route.name === "vault-add"}
        {#if vault.open}<ItemForm placeId={route.placeId} vault />{:else}<Vault />{/if}
      {:else if route.name === "vault-edit"}
        {#if vault.open}<ItemForm id={route.id} vault />{:else}<Vault />{/if}
      {:else}
        <Places addTo={route.addTo} />
      {/if}
    {/key}
  </main>
  <Dock />
</div>

{#if backup.restoreOpen}<Restore />{/if}
<DropOverlay />
<Toasts />
<ChangeToasts />
<DeleteAsk />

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
