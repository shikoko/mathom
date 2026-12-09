<script lang="ts">
  import { api, type Attachment, type Item, type ItemField, type Place } from "../api";
  import { app } from "../app.svelte";
  import House from "../components/House.svelte";
  import Icon from "../components/Icon.svelte";
  import { countdown, daysUntil, fileSize, levelName, money, placeLabel, shortDate, warranty } from "../format";
  import { drawn } from "../motion";
  import { furnitureOf, layoutPins, layoutRooms, layoutZones } from "../plan";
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
  const pins = $derived.by(() => {
    const furniture = place ? furnitureOf(place) : null;
    return layoutPins(places, rooms, zones)
      .filter((pin) => pin.id === furniture)
      .map((pin) => ({ ...pin, on: true }));
  });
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
        if (kind === "photo") photoIndex = updated.photos.length - 1;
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

    <div class="columns">
      <section class="photos" aria-label="Photos">
        <div class="main-photo" data-hero="photo">
          {#if photo}
            <img src={api.fileUrl(photo.path)} alt={item.name} />
            <button class="remove" aria-label="Remove this photo" onclick={() => remove(photo)}><Icon name="close" size={14} /></button>
            {#if item.photos.length > 1}
              <span class="counter mono">{item.photos.indexOf(photo) + 1} / {item.photos.length}</span>
            {/if}
          {:else}
            <button class="add-first" onclick={() => attach("photo")} disabled={busy}>
              <Icon name="photo" size={36} stroke={1.3} />
              <span>Add photos</span>
            </button>
          {/if}
        </div>
        <div class="thumbs">
          {#each item.photos as p, i (p.id)}
            <button
              class="thumb"
              aria-label="Show photo {i + 1}"
              aria-pressed={p === photo}
              onclick={() => (photoIndex = i)}
            >
              <img src={api.fileUrl(p.path)} alt="" />
            </button>
          {/each}
          <button class="thumb add" aria-label="Add photos" onclick={() => attach("photo")} disabled={busy}>
            <Icon name="plus" size={18} stroke={2} />
          </button>
        </div>
      </section>

      <section class="details" aria-label="Details">
        <div>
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

        {#if details.length || item.fields.length}
          <dl>
            {#each details as row}
              <div>
                <dt>{row.term}</dt>
                <dd class:mono={row.mono}>{row.value}</dd>
              </div>
            {/each}
            {#each item.fields as field, i (i)}
              <div>
                <dt>{field.label}</dt>
                {#if field.kind === "link"}
                  <dd>
                    <button class="field-link" onclick={() => openLink(field.value)} title={field.value}>{shortLink(field.value)}</button>
                  </dd>
                {:else}
                  <dd class:mono={field.kind !== "text"}>{fieldValue(field)}</dd>
                {/if}
              </div>
            {/each}
          </dl>
        {/if}

        {#if item.notes}
          <div>
            <div class="label">Notes</div>
            <p class="notes">{item.notes}</p>
          </div>
        {/if}

        {#if item.files.length}
        <div class="files">
          <div class="label">Files</div>
          {#each item.files as file (file.id)}
            <div class="file">
              <button class="open" onclick={() => open(file)} title="Open {file.fileName}">
                <Icon name="file" />
                <span class="file-name">{file.fileName}</span>
                <span class="mono kind">{file.label?.toUpperCase() ?? fileSize(file.size)}</span>
              </button>
              <button class="remove-file" aria-label="Remove {file.fileName}" onclick={() => remove(file)}>
                <Icon name="close" size={14} />
              </button>
            </div>
          {/each}
          <button class="file add-file" onclick={() => attach("file")} disabled={busy}>
            <Icon name="plus" />Add another file
          </button>
        </div>
        {/if}
      </section>

      <div class="side">
        <section class="card where" aria-label="Where it is">
          <div class="label">Where it is</div>
          {#if place && item.roomId}
            <div class="mini">
              <House {rooms} {zones} raised={[item.zoneId ?? item.roomId]} {pins} />
            </div>
          {/if}
          <div class="where-foot">
            <div>
              <div class="path">{placeLabel(item.placePath)}</div>
              {#if levelName(item.placePath)}<div class="sub">{levelName(item.placePath)}</div>{/if}
              {#if !place}<div class="sub">Edit the item to say where it is.</div>{/if}
            </div>
            {#if item.roomId && !vault}
              <button class="link" onclick={showInHouse}>Show in house</button>
            {/if}
          </div>
        </section>

        {#if status.state !== "none"}
        <section class="card warranty" aria-label="Warranty">
          <div class="label">Warranty</div>
          {#if status.state === "expired"}
            <div class="big mono dim">Ended</div>
            <div class="sub mono">on {shortDate(item.warrantyUntil!)}</div>
          {:else}
            {@const left = countdown(daysUntil(item.warrantyUntil!))}
            <div class="countdown">
              <span class="big mono" class:soon={status.state === "soon"}>{left.value} {left.unit}</span>
              <span class="sub mono">until {shortDate(item.warrantyUntil!)}</span>
            </div>
          {/if}
        </section>
        {/if}
      </div>
    </div>
  </div>
{/if}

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
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }

  .screen {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 16px 24px 8px;
  }

  .bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    min-height: 40px;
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

  .columns {
    display: flex;
    flex-wrap: wrap;
    gap: 20px;
    align-items: flex-start;
  }

  .photos,
  .details,
  .side {
    flex: 1 1 320px;
    min-width: 0;
  }

  .photos {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .main-photo {
    position: relative;
    aspect-ratio: 4 / 3;
    overflow: hidden;
    border-radius: var(--radius-l);
    background: var(--surface-2);
  }

  .main-photo img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .add-first {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    border: 0;
    background: transparent;
    color: var(--ghost);
  }

  .add-first span {
    font-size: 13px;
    color: var(--faint);
  }

  .add-first:hover span {
    color: var(--text);
  }

  .remove {
    position: absolute;
    top: 10px;
    right: 10px;
    display: flex;
    padding: 8px;
    border: 0;
    border-radius: var(--radius);
    background: color-mix(in srgb, var(--bg) 75%, transparent);
    color: var(--text);
    opacity: 0;
    transition: opacity 0.15s ease;
  }

  .main-photo:hover .remove,
  .remove:focus-visible {
    opacity: 1;
  }

  .counter {
    position: absolute;
    left: 10px;
    bottom: 10px;
    padding: 2px 6px;
    border-radius: var(--radius-s);
    background: color-mix(in srgb, var(--bg) 75%, transparent);
    color: var(--text-2);
    font-size: 11px;
  }

  .thumbs {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 8px;
  }

  .thumb {
    position: relative;
    aspect-ratio: 1;
    overflow: hidden;
    padding: 0;
    border: 0;
    border-radius: var(--radius);
    background: var(--surface-2);
  }

  .thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    opacity: 0.7;
  }

  .thumb[aria-pressed="true"] img {
    opacity: 1;
  }

  .thumb[aria-pressed="true"]::after {
    content: "";
    position: absolute;
    left: 10px;
    right: 10px;
    bottom: 6px;
    height: 2px;
    border-radius: 1px;
    background: var(--accent);
  }

  .thumb.add {
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--surface-1);
    color: var(--faint);
  }

  .thumb.add:hover {
    background: var(--surface-3);
    color: var(--text);
  }

  .details {
    display: flex;
    flex-direction: column;
    gap: 20px;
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

  dl {
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  dl div {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 12px;
    min-height: 40px;
    padding: 0 12px;
    border-radius: var(--radius);
    background: var(--surface-1);
  }

  dt {
    font-size: 13px;
    color: var(--muted);
  }

  dd {
    margin: 0;
    font-size: 13px;
    text-align: right;
  }

  .notes {
    margin-top: 6px;
    font-size: 14px;
    line-height: 1.5;
    white-space: pre-line;
  }

  .files {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .files .label {
    margin-bottom: 4px;
  }

  .file {
    display: flex;
    align-items: center;
    min-height: 44px;
    border-radius: var(--radius);
    background: var(--surface-1);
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
    min-height: 44px;
    padding: 0 4px 0 12px;
    border: 0;
    background: transparent;
    font-size: 14px;
    text-align: left;
  }

  .open :global(svg) {
    color: var(--muted);
  }

  .file-name {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .kind {
    font-size: 11px;
    color: var(--faint);
  }

  .remove-file {
    display: flex;
    margin-right: 6px;
    padding: 8px;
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
    gap: 10px;
    padding: 0 12px;
    border: 0;
    color: var(--faint);
    font-size: 13px;
  }

  .add-file:hover {
    color: var(--text);
  }

  .side {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .where,
  .warranty {
    padding: 16px;
  }

  .mini {
    height: 190px;
  }

  .where-foot {
    display: flex;
    justify-content: space-between;
    align-items: flex-end;
    gap: 12px;
    margin-top: 8px;
  }

  .path {
    font-size: 16px;
    font-weight: 500;
  }

  .sub {
    margin-top: 2px;
    font-size: 13px;
    color: var(--faint);
  }

  .field-link {
    max-width: 100%;
    padding: 0;
    border: 0;
    background: none;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-decoration: underline;
    text-decoration-color: var(--surface-5);
    text-underline-offset: 3px;
  }

  .field-link:hover {
    text-decoration-color: var(--text);
  }

  .link {
    display: flex;
    align-items: center;
    min-height: 40px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--accent);
    font-size: 13px;
    white-space: nowrap;
  }

  .warranty {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .countdown {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 10px;
  }

  .big {
    font-size: 30px;
    letter-spacing: -0.03em;
  }

  .big.soon {
    color: var(--accent);
  }

  .big.dim {
    color: var(--muted);
  }

  .countdown .sub {
    font-size: 12px;
  }
</style>
