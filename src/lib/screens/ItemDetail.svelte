<script lang="ts">
  import { api, type Attachment, type Item, type ItemField, type Place, type PlaceKind } from "../api";
  import { app } from "../app.svelte";
  import House from "../components/House.svelte";
  import Icon from "../components/Icon.svelte";
  import { countdown, daysUntil, fileSize, money, shortDate, warranty } from "../format";
  import { drawn } from "../motion";
  import { furnitureOf, itemMap, layoutPins, layoutRooms, layoutZones } from "../plan";
  import { go, paths } from "../router.svelte";
  import { inLibrary, inVault } from "../vault/state.svelte";

  let { id, vault = false }: { id: string; vault?: boolean } = $props();

  /** The library, or the vault for an item that's kept there. */
  const source = $derived(vault ? inVault : inLibrary);

  let item = $state<Item | null>(null);
  let places = $state<Place[]>([]);
  let currency = $state("EUR");
  let missing = $state(false);
  let photoIndex = $state(0);
  /** What's waiting for a yes: deleting the item, or moving it in or out of the vault. */
  let confirming = $state<"delete" | "move" | null>(null);
  let busy = $state(false);

  $effect(() => {
    void app.version;
    const wanted = id;
    Promise.all([source.item(wanted), api.places(), api.overview()]).then(
      ([found, p, o]) => {
        item = found;
        places = p;
        currency = o.currency;
        missing = false;
        drawn();
      },
      () => (missing = true),
    );
  });

  const photo = $derived(item?.photos[Math.min(photoIndex, (item?.photos.length ?? 1) - 1)] ?? null);
  const status = $derived(warranty(item?.warrantyUntil ?? null));
  const rooms = $derived(layoutRooms(places, item?.levelId ?? null));
  const zones = $derived(layoutZones(places, rooms));
  const place = $derived(places.find((p) => p.id === item?.placeId) ?? null);
  /**
   * The furniture in the item's room, named, with the one it's in or on lit
   * and named with the containers it's in there: "Shelf unit › Tools box".
   */
  const pins = $derived.by(() => {
    const furniture = place ? furnitureOf(place) : null;
    const names = new Map(places.map((p) => [p.id, p.name]));
    const path = item?.placePath ?? [];
    const boxes = path.slice(path.findIndex((c) => c.id === furniture) + 1).map((c) => c.name);
    return layoutPins(places, rooms, zones)
      .filter((pin) => pin.roomId === item?.roomId)
      .map((pin) => {
        const on = pin.id === furniture;
        return { ...pin, on, name: on ? [names.get(pin.id), ...boxes].join(" › ") : names.get(pin.id) };
      });
  });
  /** Where the map looks, and the spot it points out. */
  const map = $derived(itemMap({ roomId: item?.roomId ?? null, zoneId: item?.zoneId ?? null }, pins, rooms, zones));
  /**
   * Furniture that hasn't been put anywhere on the plan yet stands at a
   * made-up spot, so that one says so instead of giving its X and Y.
   */
  const spot = $derived(map.spot && { ...map.spot, tag: map.spot.placed ? undefined : "Not placed yet" });
  /** From the level down to the item's place. */
  const crumbs = $derived(item?.placePath.filter((c) => c.kind !== "home") ?? []);
  const KINDS: Partial<Record<PlaceKind, string>> = {
    level: "Level",
    room: "Room",
    zone: "Zone",
    furniture: "Furniture",
    container: "Container",
  };
  /** The level's plan, when the item is somewhere on it. */
  const hasMap = $derived(rooms.length > 0 && !!(item?.roomId || item?.levelId));

  // The map opens on the whole level, then flies in to where the item is.
  let zoomed = $state(false);
  const loaded = $derived(!!item);
  $effect(() => {
    if (!loaded) return;
    const timer = setTimeout(() => (zoomed = true), 450);
    return () => clearTimeout(timer);
  });

  /** What the big panel shows: the map, or the photos (always, with no map to show). */
  let stage = $state<"map" | "photos">("map");
  const showing = $derived(hasMap ? stage : "photos");

  function step(by: number) {
    const count = item?.photos.length ?? 0;
    if (count > 1) photoIndex = (Math.min(photoIndex, count - 1) + by + count) % count;
  }

  /** Arrow keys go through the photos while they're showing; Escape goes back to the map. */
  function onkeydown(event: KeyboardEvent) {
    const target = event.target as HTMLElement | null;
    if (showing !== "photos" || event.defaultPrevented || target?.closest("input, textarea, select, [contenteditable]")) return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      step(event.key === "ArrowLeft" ? -1 : 1);
    } else if (event.key === "Escape" && hasMap) {
      stage = "map";
    }
  }

  /** The photo at the top: shows the photos, or asks for the first one. */
  function cover() {
    if (item?.photos.length) stage = "photos";
    else attach("photo");
  }
  const details = $derived(
    item
      ? [
          { term: "Bought", value: item.purchasedOn ? shortDate(item.purchasedOn) : null, mono: true },
          { term: "Price", value: item.priceCents === null ? null : money(item.priceCents, item.currency ?? currency), mono: true },
          { term: "From", value: item.purchasedFrom, mono: false },
          { term: "Serial number", value: item.serial, mono: true },
        ].filter((row) => row.value)
      : [],
  );

  /** A link field shown as its site and path, without the scheme. */
  function shortLink(url: string) {
    return url.replace(/^https?:\/\//i, "").replace(/\/$/, "");
  }

  function fieldValue(field: ItemField) {
    return field.kind === "date" ? shortDate(field.value) : field.value;
  }

  async function openLink(url: string) {
    try {
      await api.openLink(url);
    } catch (error) {
      app.fail(error);
    }
  }

  async function attach(kind: "photo" | "file") {
    if (!item || busy) return;
    busy = true;
    try {
      const picked = await api.pickFiles(kind);
      if (picked.length) {
        const updated = await source.attach(item.id, kind, picked);
        item = updated;
        if (kind === "photo") {
          photoIndex = updated.photos.length - 1;
          stage = "photos";
        }
        app.changed();
      }
    } catch (error) {
      app.fail(error);
    } finally {
      busy = false;
    }
  }

  async function remove(attachment: Attachment) {
    try {
      item = await source.removeAttachment(attachment.id);
      photoIndex = Math.max(0, Math.min(photoIndex, item.photos.length - 1));
      if (!item.photos.length) stage = "map";
      app.changed();
    } catch (error) {
      app.fail(error);
    }
  }

  async function open(attachment: Attachment) {
    try {
      await source.openAttachment(attachment.id);
    } catch (error) {
      app.fail(error);
    }
  }

  async function destroy() {
    if (!item) return;
    try {
      await source.deleteItem(item.id);
      app.changed();
      go(source.backPath);
    } catch (error) {
      app.fail(error);
    }
  }

  /**
   * Into the vault: that happens on the vault's own screen, which opens it
   * (or sets it up) first. Out of it: straight away, back to the vault.
   */
  async function move() {
    if (!item) return;
    if (!vault) {
      go(paths.vault(item.id));
      return;
    }
    busy = true;
    try {
      await api.moveOutOfVault(item.id);
      app.changed();
      app.toast(`${item.name} is back in Items`);
      go(paths.vault());
    } catch (error) {
      app.fail(error);
    } finally {
      busy = false;
    }
  }

  function showInHouse() {
    if (item?.roomId) {
      app.homeRoom = item.roomId;
      app.homeLevel = item.levelId;
    }
    go(paths.home());
  }
</script>

{#if missing}
  <div class="screen">
    <a class="back" href={source.backPath}><Icon name="back" />{source.backName}</a>
    <p class="empty">This item isn't here any more.</p>
  </div>
{:else if item}
  <div class="screen">
    <div class="bar">
      <a class="back" href={source.backPath}><Icon name="back" />{source.backName}</a>
      {#if confirming === "delete"}
        <div class="confirm" role="alert">
          <span>Delete {item.name} with its photos and files?</span>
          <button class="btn" onclick={() => (confirming = null)}>Keep it</button>
          <button class="btn danger" onclick={destroy}>Delete</button>
        </div>
      {:else if confirming === "move"}
        <div class="confirm" role="alert">
          {#if vault}
            <span>Take {item.name} out of the vault? It shows on Home, in Items and in search again.</span>
            <button class="btn" onclick={() => (confirming = null)}>Keep it here</button>
            <button class="btn" onclick={move} disabled={busy}>Take it out</button>
          {:else}
            <span>Move {item.name} into the vault? It's encrypted and leaves Home, Items and search.</span>
            <button class="btn" onclick={() => (confirming = null)}>Keep it here</button>
            <button class="btn primary" onclick={move}><Icon name="lock" size={15} stroke={2} />Move to vault</button>
          {/if}
        </div>
      {:else}
        <div class="actions">
          <button class="btn" onclick={() => (confirming = "move")} title={vault ? "Back into Items" : "Keep it encrypted, out of lists and search"}>
            <Icon name={vault ? "unlock" : "lock"} size={15} stroke={2} />{vault ? "Take out of vault" : "Move to vault"}
          </button>
          <a class="btn" href={source.editPath(item.id)}>Edit</a>
          <button class="btn icon" aria-label="Delete item" title="Delete item" onclick={() => (confirming = "delete")}>
            <Icon name="trash" />
          </button>
        </div>
      {/if}
    </div>

    <header class="head">
      <button
        class="cover"
        data-hero="photo"
        onclick={cover}
        disabled={busy && !photo}
        aria-label={item.photos.length ? "Show photos" : "Add photos"}
        title={item.photos.length ? "Show photos" : "Add photos"}
      >
        {#if item.photos[0]}
          <img src={api.fileUrl(item.photos[0].path)} alt="" />
          {#if item.photos.length > 1}<span class="more mono">+{item.photos.length - 1}</span>{/if}
        {:else}
          <Icon name="photo" size={26} stroke={1.4} />
          <span class="mono">Add</span>
        {/if}
      </button>
      <div class="title">
        {#if vault}<span class="in-vault mono"><Icon name="lock" size={13} stroke={2} />In the vault</span>{/if}
        <h1><span data-hero="name">{item.name}</span></h1>
        {#if item.tags.length}
          <div class="tags">
            <!-- Search is the library's; the vault's own list finds its tags. -->
            {#each item.tags as tag}
              {#if vault}<span class="tag">{tag}</span>{:else}<a class="tag" href={paths.search(tag)}>{tag}</a>{/if}
            {/each}
          </div>
        {/if}
      </div>
    </header>

    <section class="banner" class:alone={!hasMap && !item.photos.length} aria-label="Where it is">
      {#if hasMap || item.photos.length}
        <div class="stage">
          {#if showing === "map"}
            <div class="map">
              <House
                {rooms}
                {zones}
                raised={item.roomId ? [item.zoneId ?? item.roomId] : []}
                {pins}
                labels="hover"
                focus={zoomed ? map.focus : null}
                near={zoomed ? map.near : null}
                locate={zoomed ? spot : null}
              />
            </div>
          {:else if photo}
            <div class="photo">
              <img src={api.fileUrl(photo.path)} alt={item.name} />
              {#if item.photos.length > 1}
                <button class="turn back" aria-label="Previous photo" title="Previous photo" onclick={() => step(-1)}>
                  <Icon name="chevron" size={20} stroke={2} />
                </button>
                <button class="turn" aria-label="Next photo" title="Next photo" onclick={() => step(1)}>
                  <Icon name="chevron" size={20} stroke={2} />
                </button>
              {/if}
              <div class="strip">
                {#each item.photos as p, i (p.id)}
                  <button class="thumb" aria-label="Show photo {i + 1}" aria-pressed={p === photo} onclick={() => (photoIndex = i)}>
                    <img src={api.fileUrl(p.path)} alt="" />
                  </button>
                {/each}
                <button class="thumb add" aria-label="Add photos" title="Add photos" onclick={() => attach("photo")} disabled={busy}>
                  <Icon name="plus" size={16} stroke={2} />
                </button>
                <button class="thumb add drop" aria-label="Remove this photo" title="Remove this photo" onclick={() => remove(photo)}>
                  <Icon name="trash" size={15} />
                </button>
              </div>
            </div>
          {/if}

          <!-- A sight around the panel, and what it's showing. -->
          <span class="corner tl"></span><span class="corner tr"></span><span class="corner bl"></span><span class="corner br"></span>
          <div class="hud mono">
            {#if showing === "map"}
              <span>Locating</span><span class="on">{crumbs.at(-1)?.name}</span>
            {:else}
              <span>Photo</span><span class="on">{item.photos.indexOf(photo!) + 1} / {item.photos.length}</span>
            {/if}
          </div>
          {#if hasMap && item.photos.length}
            <div class="views mono" role="group" aria-label="Show">
              <button aria-pressed={showing === "map"} onclick={() => (stage = "map")}>Map</button>
              <button aria-pressed={showing === "photos"} onclick={() => (stage = "photos")}>Photos {item.photos.length}</button>
            </div>
          {/if}
        </div>
      {/if}

      <div class="trail">
        <div class="label">Where it is</div>
        {#if crumbs.length}
          <ol>
            {#each crumbs as crumb, i (crumb.id)}
              <li class:last={i === crumbs.length - 1}>
                <span class="kind mono">{KINDS[crumb.kind] ?? crumb.kind}</span>
                <span class="place">{crumb.name}</span>
              </li>
            {/each}
          </ol>
        {:else}
          <p class="unplaced">Not anywhere yet. <a href={source.editPath(item.id)}>Edit the item</a> to say where it is.</p>
        {/if}
        {#if item.roomId && !vault}
          <button class="link" onclick={showInHouse}>Show in house</button>
        {/if}
      </div>
    </section>

    {#if details.length || item.fields.length || status.state !== "none"}
      <dl class="facts">
        {#each details as row}
          <div class="fact">
            <dt class="label">{row.term}</dt>
            <dd class:mono={row.mono}>{row.value}</dd>
          </div>
        {/each}
        {#each item.fields as field, i (i)}
          <div class="fact">
            <dt class="label">{field.label}</dt>
            {#if field.kind === "link"}
              <dd>
                <button class="field-link" onclick={() => openLink(field.value)} title={field.value}>{shortLink(field.value)}</button>
              </dd>
            {:else}
              <dd class:mono={field.kind !== "text"}>{fieldValue(field)}</dd>
            {/if}
          </div>
        {/each}
        {#if status.state !== "none"}
          <div class="fact">
            <dt class="label">Warranty</dt>
            {#if status.state === "expired"}
              <dd class="mono dim">Ended {shortDate(item.warrantyUntil!)}</dd>
            {:else}
              {@const left = countdown(daysUntil(item.warrantyUntil!))}
              <dd class="mono" class:soon={status.state === "soon"} title="Until {shortDate(item.warrantyUntil!)}">
                {left.value} {left.unit} left
              </dd>
            {/if}
          </div>
        {/if}
      </dl>
    {/if}

    {#if item.notes}
      <div class="notes">
        <span class="label">Notes</span>
        <p>{item.notes}</p>
      </div>
    {/if}

    {#if item.files.length}
      <div class="files">
        <span class="label">Files</span>
        <div class="file-list">
          {#each item.files as file (file.id)}
            <div class="file">
              <button class="open" onclick={() => open(file)} title="Open {file.fileName}">
                <Icon name="file" />
                <span class="file-name">{file.fileName}</span>
                <span class="mono size">{file.label?.toUpperCase() ?? fileSize(file.size)}</span>
              </button>
              <button class="remove-file" aria-label="Remove {file.fileName}" onclick={() => remove(file)}>
                <Icon name="close" size={14} />
              </button>
            </div>
          {/each}
          <button class="file add-file" onclick={() => attach("file")} disabled={busy}>
            <Icon name="plus" />Add a file
          </button>
        </div>
      </div>
    {/if}
  </div>
{/if}

<svelte:window {onkeydown} />

<style>
  /* Says where this item is kept, in the vault's colours. */
  .in-vault {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    margin-bottom: 10px;
    padding: 3px 8px;
    border-radius: var(--radius-s);
    background: var(--accent-floor);
    color: var(--accent);
    font-size: 11px;
    letter-spacing: var(--caps);
    text-transform: uppercase;
  }

  .screen {
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding: 16px 24px 8px;
  }

  .bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    min-height: 40px;
    margin-bottom: -4px;
  }

  .back {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 40px;
    color: var(--muted);
    font-size: 14px;
  }

  .back:hover {
    color: var(--text);
  }

  .actions,
  .confirm {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .confirm span {
    margin-right: 4px;
    font-size: 14px;
  }

  /* The photo and the name. */
  .head {
    display: flex;
    align-items: center;
    gap: 18px;
  }

  .cover {
    position: relative;
    flex: none;
    width: 88px;
    height: 88px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    padding: 0;
    overflow: hidden;
    border: 0;
    border-radius: var(--radius);
    background: var(--surface-2);
    color: var(--ghost);
    font-size: 10px;
    letter-spacing: var(--caps);
    text-transform: uppercase;
  }

  .cover:hover:not(:disabled) {
    background: var(--surface-3);
    color: var(--text);
  }

  .cover img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .more {
    position: absolute;
    right: 4px;
    bottom: 4px;
    padding: 1px 5px;
    border-radius: 4px;
    background: color-mix(in srgb, var(--bg) 80%, transparent);
    color: var(--text);
    font-size: 10px;
  }

  .title {
    min-width: 0;
  }

  h1 {
    font-size: 30px;
    font-weight: 600;
    letter-spacing: -0.02em;
  }

  .tags {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 10px;
  }

  a.tag:hover {
    background: var(--surface-3);
  }

  /* The banner: the house (or the photos) across the page, and the way to
     the item down the side. */
  .banner {
    display: grid;
    grid-template-columns: minmax(0, 1fr) clamp(240px, 26%, 340px);
    height: clamp(320px, 46vh, 520px);
    overflow: hidden;
    border-radius: var(--radius-l);
    background: var(--surface-1);
  }

  .banner.alone {
    grid-template-columns: minmax(0, 1fr);
    height: auto;
  }

  .stage {
    position: relative;
    min-width: 0;
  }

  .map {
    position: absolute;
    inset: 0;
  }

  .corner {
    position: absolute;
    width: 14px;
    height: 14px;
    border: 0 solid var(--muted);
    pointer-events: none;
  }

  .corner.tl {
    top: 12px;
    left: 12px;
    border-top-width: 2px;
    border-left-width: 2px;
  }

  .corner.tr {
    top: 12px;
    right: 12px;
    border-top-width: 2px;
    border-right-width: 2px;
  }

  .corner.bl {
    bottom: 12px;
    left: 12px;
    border-bottom-width: 2px;
    border-left-width: 2px;
  }

  .corner.br {
    bottom: 12px;
    right: 12px;
    border-bottom-width: 2px;
    border-right-width: 2px;
  }

  .hud {
    position: absolute;
    top: 22px;
    left: 34px;
    display: flex;
    gap: 12px;
    color: var(--faint);
    font-size: 11px;
    letter-spacing: var(--caps);
    text-transform: uppercase;
    pointer-events: none;
  }

  .hud .on {
    color: var(--accent);
  }

  .views {
    position: absolute;
    top: 16px;
    right: 32px;
    display: flex;
    gap: 2px;
    padding: 2px;
    border-radius: var(--radius);
    background: color-mix(in srgb, var(--surface-2) 90%, transparent);
  }

  .views button {
    height: 26px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--radius-s);
    background: transparent;
    color: var(--faint);
    font: inherit;
    font-size: 11px;
    letter-spacing: var(--caps);
    text-transform: uppercase;
  }

  .views button:hover {
    color: var(--text);
  }

  .views button[aria-pressed="true"] {
    background: var(--surface-4);
    color: var(--text-strong);
  }

  /* The photos, on the same panel as the map. */
  .photo {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 52px 56px 76px;
  }

  .photo > img {
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
    border-radius: var(--radius-s);
  }

  .turn {
    position: absolute;
    top: 50%;
    right: 12px;
    display: flex;
    padding: 10px;
    border: 0;
    border-radius: var(--radius);
    background: color-mix(in srgb, var(--surface-2) 85%, transparent);
    color: var(--text);
    translate: 0 -50%;
    opacity: 0;
    transition: opacity 0.15s ease;
  }

  .turn.back {
    right: auto;
    left: 12px;
    rotate: 180deg;
  }

  .photo:hover .turn,
  .turn:focus-visible {
    opacity: 1;
  }

  .turn:hover {
    background: var(--surface-4);
  }

  .strip {
    position: absolute;
    left: 50%;
    bottom: 18px;
    display: flex;
    gap: 6px;
    max-width: calc(100% - 96px);
    overflow-x: auto;
    translate: -50% 0;
  }

  .thumb {
    position: relative;
    flex: none;
    width: 40px;
    height: 40px;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    overflow: hidden;
    border: 0;
    border-radius: var(--radius-s);
    background: var(--surface-2);
    color: var(--faint);
  }

  .thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    opacity: 0.55;
  }

  .thumb[aria-pressed="true"] img,
  .thumb:hover img {
    opacity: 1;
  }

  .thumb[aria-pressed="true"]::after {
    content: "";
    position: absolute;
    left: 8px;
    right: 8px;
    bottom: 4px;
    height: 2px;
    border-radius: 1px;
    background: var(--accent);
  }

  .thumb.drop {
    margin-left: 8px;
  }

  .thumb.add:hover:not(:disabled) {
    background: var(--surface-4);
    color: var(--text);
  }

  .trail {
    display: flex;
    flex-direction: column;
    gap: 18px;
    min-height: 0;
    padding: 24px 28px;
    background: var(--surface-2);
  }

  .trail ol {
    flex: 1;
    min-height: 0;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    list-style: none;
  }

  .trail li {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 0 0 16px 20px;
  }

  .trail li::before {
    content: "";
    position: absolute;
    left: 3px;
    top: 6px;
    width: 6px;
    height: 6px;
    border-radius: 1px;
    background: var(--surface-4);
  }

  .trail li:not(.last)::after {
    content: "";
    position: absolute;
    left: 5.5px;
    top: 16px;
    bottom: 2px;
    width: 1px;
    background: var(--surface-4);
  }

  .trail li.last::before {
    background: var(--accent);
  }

  .kind {
    color: var(--faint);
    font-size: 10px;
    letter-spacing: var(--caps);
    text-transform: uppercase;
  }

  .place {
    color: var(--text);
    font-size: 16px;
    overflow-wrap: anywhere;
  }

  .last .place {
    color: var(--text-strong);
    font-size: 20px;
    font-weight: 500;
  }

  .unplaced {
    flex: 1;
    color: var(--muted);
    font-size: 14px;
    line-height: 1.5;
  }

  .unplaced a {
    color: var(--accent);
  }

  .link {
    align-self: flex-start;
    padding: 0;
    border: 0;
    background: none;
    color: var(--accent);
    font-size: 14px;
    white-space: nowrap;
  }

  /* What's known about it, in a row of tiles. */
  .facts {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
    gap: 8px;
    margin: 0;
  }

  .fact {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
    padding: 14px 16px;
    border-radius: var(--radius);
    background: var(--surface-2);
  }

  .fact dd {
    margin: 0;
    color: var(--text-strong);
    font-size: 15px;
    overflow-wrap: anywhere;
  }

  .fact dd.dim {
    color: var(--muted);
  }

  .fact dd.soon {
    color: var(--accent);
  }

  .field-link {
    max-width: 100%;
    padding: 0;
    border: 0;
    background: none;
    overflow: hidden;
    color: inherit;
    font: inherit;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-decoration: underline;
    text-decoration-color: var(--surface-5);
    text-underline-offset: 3px;
  }

  .field-link:hover {
    text-decoration-color: var(--text);
  }

  .notes {
    display: flex;
    align-items: baseline;
    gap: 16px;
  }

  .notes p {
    color: var(--text);
    font-size: 14px;
    line-height: 1.5;
    white-space: pre-line;
  }

  .files {
    display: flex;
    align-items: baseline;
    gap: 16px;
  }

  .file-list {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    min-width: 0;
  }

  .file {
    display: flex;
    align-items: center;
    max-width: 320px;
    min-height: 40px;
    border: 0;
    border-radius: var(--radius);
    background: var(--surface-2);
  }

  .file:hover {
    background: var(--surface-3);
  }

  .open {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 40px;
    padding: 0 4px 0 12px;
    border: 0;
    background: transparent;
    font-size: 13px;
    text-align: left;
  }

  .open :global(svg) {
    flex: none;
    color: var(--muted);
  }

  .file-name {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .size {
    font-size: 11px;
    color: var(--faint);
  }

  .remove-file {
    display: flex;
    margin-right: 4px;
    padding: 6px;
    border: 0;
    border-radius: var(--radius);
    background: transparent;
    color: var(--faint);
    opacity: 0;
  }

  .file:hover .remove-file,
  .remove-file:focus-visible {
    opacity: 1;
  }

  .remove-file:hover {
    background: var(--surface-4);
    color: var(--text);
  }

  .add-file {
    gap: 8px;
    padding: 0 12px;
    background: transparent;
    color: var(--faint);
    font-size: 13px;
  }

  .add-file:hover:not(:disabled) {
    color: var(--text);
  }
</style>
