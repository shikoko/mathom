<script lang="ts">
  // The vault. Things kept here never show on Home, in Items or in search,
  // even while it's open: it has its own list, its own search and its own
  // house. Locked, it's a door; the first time, it's set up here.
  import { untrack } from "svelte";
  import { api, errorMessage, type ItemSummary, type Place } from "../api";
  import { app } from "../app.svelte";
  import House from "../components/House.svelte";
  import Icon from "../components/Icon.svelte";
  import Thumb from "../components/Thumb.svelte";
  import { money, placeLabel, plural } from "../format";
  import { drawn } from "../motion";
  import { furnitureOf, layoutPins, layoutRooms, levelsOf } from "../plan";
  import { go, paths, replaceQuietly } from "../router.svelte";
  import LedLock from "./LedLock.svelte";
  import RecoveryKey from "./RecoveryKey.svelte";
  import Unlock from "./Unlock.svelte";
  import { clock, DEVICE_NAME, vault } from "./state.svelte";

  /** An item from the library to move in once the vault is open. */
  let { move = null }: { move?: string | null } = $props();

  let places = $state<Place[]>([]);
  let items = $state<ItemSummary[]>([]);
  let found = $state<ItemSummary[] | null>(null);
  let query = $state("");
  let currency = $state("EUR");
  let roomFilter = $state<string | null>(null);
  /** The name of the item waiting to move in, for the door to say. */
  let moving = $state<string | null>(null);

  // Setting up: a passphrase twice, then the recovery key.
  let first = $state("");
  let again = $state("");
  let setupError = $state("");
  let recovery = $state<string | null>(null);
  let saved = $state(false);
  /** From creating the vault until its recovery key has been saved. */
  let settingUp = $state(false);
  let offerDevice = $state(false);

  $effect(() => {
    const wanted = move;
    if (!wanted) return;
    api.item(wanted).then(
      (item) => (moving = item.name),
      () => (moving = null),
    );
  });

  // What's inside, whenever it opens or changes.
  $effect(() => {
    void app.version;
    if (!vault.open) {
      items = [];
      drawn();
      return;
    }
    Promise.all([api.vaultPlaces(), api.vaultItems(), api.overview()]).then(([p, i, o]) => {
      places = p;
      items = i;
      currency = o.currency;
      drawn();
    }, app.fail);
  });

  // Its own search, over what's inside only.
  $effect(() => {
    const q = query.trim();
    void app.version;
    if (!q || !vault.open) {
      found = null;
      return;
    }
    const timer = setTimeout(() => {
      api.vaultSearch(q).then((hits) => {
        if (query.trim() === q) found = hits;
      }, app.fail);
    }, 120);
    return () => clearTimeout(timer);
  });

  // Once it's open, an item waiting to move in goes in, once.
  let moved = false;
  $effect(() => {
    if (!vault.open || !move || settingUp || moved) return;
    const id = move;
    moved = true;
    untrack(() => {
      replaceQuietly(paths.vault());
      api.moveIntoVault(id).then((newId) => {
        app.changed();
        app.toast(`Moved ${moving ?? "it"} into the vault`);
        go(paths.vaultItem(newId));
      }, app.fail);
    });
  });

  const shown = $derived.by(() => {
    const list = found ?? items;
    return roomFilter ? list.filter((i) => i.roomId === roomFilter) : list;
  });
  const byId = $derived(new Map(places.map((p) => [p.id, p])));
  const levels = $derived(levelsOf(places));
  /** The level holding the most of what's in the vault. */
  const levelId = $derived.by(() => {
    if (levels.length === 0) return null;
    const counts = new Map<string, number>();
    for (const item of items) if (item.levelId) counts.set(item.levelId, (counts.get(item.levelId) ?? 0) + 1);
    return [...levels].sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0))[0].id;
  });
  const rooms = $derived(layoutRooms(places, levelId));
  const raised = $derived([...new Set(shown.map((i) => i.roomId).filter((id): id is string => !!id))]);
  const pins = $derived.by(() => {
    const holding = new Set(shown.map((i) => (i.placeId && byId.has(i.placeId) ? furnitureOf(byId.get(i.placeId)!) : null)));
    return layoutPins(places, rooms)
      .filter((pin) => holding.has(pin.id))
      .map((pin) => ({ ...pin, on: true, name: byId.get(pin.id)?.name }));
  });
  const value = $derived(items.reduce((sum, i) => sum + (!i.currency || i.currency === currency ? (i.priceCents ?? 0) : 0), 0));
  const keptIn = $derived(
    raised
      .map((id) => byId.get(id)?.name)
      .filter(Boolean)
      .join(", "),
  );
  const ring = Array.from({ length: 36 }, (_, n) => (n / 36) * Math.PI * 2);

  async function create(event: SubmitEvent) {
    event.preventDefault();
    setupError = "";
    if (first !== again) {
      setupError = "The two don't match. Type it again.";
      return;
    }
    settingUp = true;
    try {
      recovery = await vault.create(first);
      first = again = "";
    } catch (e) {
      settingUp = false;
      setupError = errorMessage(e);
    }
  }

  function done() {
    offerDevice = !!vault.status?.device && !vault.status.slots.includes("device");
    recovery = null;
    saved = false;
    settingUp = false;
  }

  async function turnOnDevice() {
    try {
      vault.set(await api.setVaultDevice(true));
      offerDevice = false;
      app.toast(`${vault.device} opens the vault now`);
    } catch (error) {
      app.fail(error);
    }
  }

  function pickRoom(roomId: string) {
    roomFilter = roomFilter === roomId ? null : roomId;
  }
</script>

{#snippet dial(lit: boolean)}
  <div class="dial" class:turning={vault.opening} class:lit>
    <svg class="ring" viewBox="-110 -110 220 220" aria-hidden="true">
      {#each ring as a, n (n)}
        <rect x={Math.cos(a) * 96 - 3} y={Math.sin(a) * 96 - 3} width="6" height="6" class:tick={n % 9 === 0} />
      {/each}
      {#each ring.filter((_, n) => n % 2 === 0) as a, n (n)}
        <rect x={Math.cos(a) * 80 - 2} y={Math.sin(a) * 80 - 2} width="4" height="4" class="inner" />
      {/each}
    </svg>
    <div class="lock"><LedLock cell={7} asking={vault.opening} open={!!recovery} /></div>
  </div>
{/snippet}

{#if !vault.status}
  <div class="door"></div>
{:else if settingUp && recovery}
  <div class="door wide">
    {@render dial(true)}
    <h1>Your recovery key</h1>
    <p class="muted">
      If you ever forget your passphrase, this opens the vault. MATHOM doesn't keep a copy, so write it down or keep it in
      your password manager.
    </p>
    <div class="recovery"><RecoveryKey value={recovery} bind:saved /></div>
    <button class="btn primary" disabled={!saved} onclick={done}>Open the vault</button>
  </div>
{:else if !vault.setUp || settingUp}
  <div class="door">
    {@render dial(false)}
    <h1>Set up your vault</h1>
    <p class="muted">
      Keep passports, spare keys, cash and the like out of Home, Items and search. They're encrypted on this computer and
      only show here, once you open it. The assistant and AI apps never see them.
    </p>
    {#if moving}<p class="moving"><Icon name="lock" size={14} stroke={2} />{moving} moves in once it's set up.</p>{/if}
    <form class="setup" onsubmit={create}>
      <input type="password" bind:value={first} placeholder="Choose a passphrase" aria-label="Passphrase" autocomplete="new-password" />
      <input type="password" bind:value={again} placeholder="Type it again" aria-label="Passphrase again" autocomplete="new-password" />
      <p class="hint">At least 8 characters. A few words you'll remember work well.</p>
      {#if setupError}<p class="error" role="alert">{setupError}</p>{/if}
      <button class="btn primary" disabled={vault.opening || !first || !again}>
        {vault.opening ? "Setting up…" : "Create the vault"}
      </button>
    </form>
  </div>
{:else if !vault.open}
  <div class="door">
    {@render dial(false)}
    <h1>Vault</h1>
    <p class="muted">Locked. What's inside is encrypted and kept out of Home, Items and search.</p>
    {#if moving}<p class="moving"><Icon name="lock" size={14} stroke={2} />Open it to move {moving} in.</p>{/if}
    <Unlock />
  </div>
{:else}
  <div class="screen">
    <section class="list">
      <div class="head">
        <div>
          <h1><Icon name="unlock" size={22} />Vault</h1>
          <p class="muted">
            {plural(items.length, "thing")}{#if value}&nbsp;· <span class="mono">{money(value, currency)}</span>{/if}
          </p>
        </div>
        <button class="btn close" onclick={() => vault.lock()} title="Lock the vault now. It locks by itself when you leave it.">
          <Icon name="lock" size={15} stroke={2} />Lock<span class="mono">{clock(vault.left)}</span>
        </button>
      </div>

      {#if offerDevice}
        <div class="offer">
          <span class="text">
            <strong>Open it with {vault.status?.device ? DEVICE_NAME[vault.status.device] : ""} next time?</strong>
            <span>Your face, fingerprint or PIN instead of the passphrase.</span>
          </span>
          <button class="btn" onclick={() => (offerDevice = false)}>Not now</button>
          <button class="btn primary" onclick={turnOnDevice}>Turn on</button>
        </div>
      {/if}
      {#if vault.status?.damaged}
        <p class="error">{plural(vault.status.damaged, "thing")} in the vault couldn't be read.</p>
      {/if}

      <div class="box">
        <Icon name="search" size={16} stroke={2} />
        <input bind:value={query} placeholder="Search the vault" aria-label="Search the vault" />
      </div>

      {#if roomFilter}
        <button class="filter" onclick={() => (roomFilter = null)}>
          In {byId.get(roomFilter)?.name}<Icon name="close" size={12} stroke={2} />
        </button>
      {/if}

      <div class="rows">
        {#each shown as item (item.id)}
          <a class="row" href={paths.vaultItem(item.id)}>
            <Thumb src={item.cover} size={40} radius={6} icon />
            <span class="text">
              <span class="name">{item.name}</span>
              <span class="sub">{placeLabel(item.placePath)}</span>
            </span>
            {#if item.priceCents}<span class="mono price">{money(item.priceCents, item.currency ?? currency)}</span>{/if}
          </a>
        {:else}
          <p class="empty">
            {#if query.trim()}
              Nothing in the vault matches.
            {:else}
              Nothing in the vault yet. Add something, or open an item in Items and choose Move to vault.
            {/if}
          </p>
        {/each}
      </div>
      <a class="btn add" href={paths.vaultAdd(roomFilter)}><Icon name="plus" />Add to the vault</a>
    </section>

    <aside class="house">
      <div class="label">In the house</div>
      <div class="mini"><House {rooms} {raised} {pins} labels="raised" onpick={pickRoom} /></div>
      {#if keptIn}<div class="found">Kept in {keptIn}</div>{/if}
    </aside>
  </div>
{/if}

<style>
  .door {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    padding: 24px;
    text-align: center;
  }

  .dial {
    position: relative;
    width: 200px;
    height: 200px;
    margin-bottom: 8px;
  }

  .ring {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    transition: transform 1.6s cubic-bezier(0.5, 0, 0.2, 1);
  }

  .ring rect {
    fill: var(--surface-4);
  }

  .ring rect.tick {
    fill: var(--accent);
    filter: drop-shadow(0 0 4px var(--accent));
  }

  .ring rect.inner {
    fill: var(--surface-3);
  }

  .turning .ring {
    transform: rotate(250deg);
  }

  .lock {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
  }

  .door h1 {
    font-size: 30px;
    font-weight: 600;
    letter-spacing: -0.02em;
    color: var(--text-strong);
  }

  .door > p {
    max-width: 420px;
    font-size: 14px;
    line-height: 1.5;
  }

  .door .muted {
    margin-bottom: 8px;
  }

  .moving {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 12px;
    border-radius: var(--radius);
    background: var(--accent-floor);
    color: var(--accent);
  }

  .setup {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 100%;
    max-width: 380px;
  }

  .setup input {
    height: 40px;
    padding: 0 12px;
    border: 0;
    border-radius: var(--radius);
    background: var(--surface-2);
    color: var(--text);
    font-size: 14px;
    outline: none;
  }

  .setup input:focus {
    background: var(--surface-3);
  }

  .setup input::placeholder {
    color: var(--faint);
  }

  .hint {
    font-size: 12px;
    color: var(--muted);
  }

  .setup .btn {
    margin-top: 6px;
  }

  .error {
    font-size: 13px;
    color: var(--danger);
  }

  .wide .recovery {
    width: 100%;
    max-width: 520px;
    text-align: left;
  }

  .wide .btn {
    margin-top: 8px;
  }

  .screen {
    flex: 1;
    display: flex;
    gap: 24px;
    padding: 20px 24px 8px;
    min-height: 0;
  }

  .list {
    width: 460px;
    flex: none;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
  }

  .head h1 {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 30px;
    font-weight: 600;
    letter-spacing: -0.02em;
    color: var(--text-strong);
  }

  .head h1 :global(svg) {
    color: var(--accent);
  }

  .head p {
    margin-top: 6px;
    font-size: 14px;
  }

  .close {
    gap: 8px;
    background: var(--accent-floor);
    color: var(--accent);
  }

  .close:hover:not(:disabled) {
    background: var(--accent-wall-dark);
  }

  .close .mono {
    min-width: 34px;
    font-size: 13px;
  }

  .offer {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 12px 14px;
    border-radius: var(--radius-l);
    background: var(--surface-2);
  }

  .offer .text {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 13px;
  }

  .offer strong {
    font-weight: 500;
    color: var(--text-strong);
  }

  .offer .text span {
    color: var(--muted);
    font-size: 12px;
  }

  .offer .btn {
    background: var(--surface-3);
  }

  .offer .btn.primary {
    background: var(--accent);
  }

  .box {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 44px;
    padding: 0 14px;
    border-radius: var(--radius);
    background: var(--surface-2);
    color: var(--muted);
  }

  .box input {
    flex: 1;
    height: 100%;
    background: none;
    border: 0;
    outline: 0;
    color: var(--text);
    font-size: 15px;
  }

  .box input::placeholder {
    color: var(--faint);
  }

  .filter {
    align-self: flex-start;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    border: 0;
    border-radius: var(--radius-s);
    background: var(--accent-floor);
    color: var(--accent);
    font-size: 12px;
  }

  .rows {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 12px;
    border-radius: var(--radius);
    background: var(--surface-1);
  }

  .row:hover {
    background: var(--surface-2);
  }

  .text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .name {
    font-size: 15px;
    color: var(--text-strong);
  }

  .sub {
    font-size: 12px;
    color: var(--muted);
  }

  .price {
    font-size: 13px;
    color: var(--muted);
  }

  .empty {
    padding: 12px 2px;
    font-size: 14px;
    color: var(--muted);
  }

  .add {
    align-self: flex-start;
  }

  .house {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
  }

  .mini {
    flex: 1;
    min-height: 360px;
    position: relative;
  }

  .found {
    font-size: 14px;
    color: var(--text-2);
  }
</style>
