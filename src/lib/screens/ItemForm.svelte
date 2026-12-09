<script lang="ts">
  // Adding or editing an item, on a page of its own. Only the name and the
  // place are always there; every other field is added when it's needed, as
  // in a password manager, and the item page shows only what was added.
  import { tick, untrack } from "svelte";
  import {
    api,
    errorMessage,
    type Attachment,
    type FieldKind,
    type Item,
    type ItemField,
    type ItemInput,
    type PickedFile,
    type Place,
    type PlaceKind,
  } from "../api";
  import { app } from "../app.svelte";
  import House, { type HousePin } from "../components/House.svelte";
  import Icon from "../components/Icon.svelte";
  import { moneyInput, parseMoney, placeLabel, withinRoom } from "../format";
  import { drawn } from "../motion";
  import { ariaShortcut, modHeld, shortcut } from "../platform";
  import { furnitureOf, layoutPins, layoutRooms, layoutZones, levelsOf } from "../plan";
  import { go, swap } from "../router.svelte";
  import { inLibrary, inVault } from "../vault/state.svelte";

  let {
    id = null,
    placeId = null,
    vault = false,
  }: { id?: string | null; placeId?: string | null; vault?: boolean } = $props();

  /** The library, or the vault for an item that's kept there. */
  const source = $derived(vault ? inVault : inLibrary);

  type Builtin = "price" | "bought" | "from" | "serial" | "warranty" | "tags" | "notes";
  const BUILTINS: { key: Builtin; label: string }[] = [
    { key: "price", label: "Price" },
    { key: "bought", label: "Bought on" },
    { key: "from", label: "Bought from" },
    { key: "serial", label: "Serial number" },
    { key: "warranty", label: "Warranty until" },
    { key: "tags", label: "Tags" },
    { key: "notes", label: "Notes" },
  ];
  const KINDS: { kind: FieldKind; label: string; hint: string }[] = [
    { kind: "text", label: "Text", hint: "Model, colour, size" },
    { kind: "number", label: "Number", hint: "Watts, shutter count" },
    { kind: "date", label: "Date", hint: "Last serviced" },
    { kind: "link", label: "Link", hint: "Product page, manual online" },
  ];
  const PLACEHOLDER: Record<FieldKind, string> = {
    text: "",
    number: "0",
    date: "",
    link: "example.com/manual",
  };

  let item = $state<Item | null>(null);
  let places = $state<Place[]>([]);
  let currency = $state("EUR");
  let ready = $state(false);

  let name = $state("");
  let place = $state<string | null>(null);
  /** Built-in fields on the form, in the order they were added. */
  let shown = $state<Builtin[]>([]);
  let values = $state({ price: "", bought: "", from: "", serial: "", warranty: "", notes: "" });
  let tags = $state<string[]>([]);
  let tagDraft = $state("");
  let fields = $state<(ItemField & { uid: number })[]>([]);
  let newPhotos = $state<PickedFile[]>([]);
  let newFiles = $state<PickedFile[]>([]);
  /** Photos and files to take off the item when it's saved. */
  let dropped = $state<string[]>([]);
  let menu = $state(false);
  /** The menu opens upwards when there's more room above the button than below it. */
  let menuUp = $state(false);
  let menuMax = $state<number>();
  let menuEl = $state<HTMLDivElement>();
  let error = $state("");
  let saving = $state(false);
  let nameInput = $state<HTMLInputElement>();
  let nextUid = 1;

  // A new item starts with its name.
  $effect(() => {
    if (ready && !item) nameInput?.focus();
  });

  $effect(() => {
    const wanted = id;
    const start = untrack(() => placeId);
    Promise.all([api.places(), api.overview(), wanted ? source.item(wanted) : null]).then(([p, o, found]) => {
      places = p;
      currency = o.currency;
      if (found) fill(found);
      else place = p.some((x) => x.id === start) ? start : null;
      ready = true;
      drawn();
    }, app.fail);
  });

  function fill(found: Item) {
    item = found;
    name = found.name;
    place = found.placeId;
    values = {
      price: moneyInput(found.priceCents),
      bought: found.purchasedOn ?? "",
      from: found.purchasedFrom ?? "",
      serial: found.serial ?? "",
      warranty: found.warrantyUntil ?? "",
      notes: found.notes ?? "",
    };
    tags = [...found.tags];
    fields = found.fields.map((f) => ({ ...f, uid: nextUid++ }));
    shown = BUILTINS.map((b) => b.key).filter((key) => (key === "tags" ? tags.length > 0 : values[key] !== ""));
  }

  // Where it is: a level, a room on its house, then a spot in that room.

  const chosen = $derived(places.find((p) => p.id === place) ?? null);
  const levels = $derived(levelsOf(places));
  let levelPick = $state<string | null>(null);
  const levelId = $derived.by(() => {
    if (levels.length === 0) return null;
    return (
      levels.find((l) => l.id === levelPick)?.id ??
      chosen?.levelId ??
      levels.find((l) => l.id === app.homeLevel)?.id ??
      levels.reduce((best, l) => (l.totalCount > best.totalCount ? l : best), levels[0]).id
    );
  });
  const rooms = $derived(layoutRooms(places, levelId));
  const zones = $derived(layoutZones(places, rooms));
  const roomId = $derived(chosen?.roomId && rooms.some((r) => r.id === chosen.roomId) ? chosen.roomId : null);
  const room = $derived(places.find((p) => p.id === roomId) ?? null);
  const furnitureId = $derived(chosen ? furnitureOf(chosen) : null);
  const pins = $derived<HousePin[]>(
    layoutPins(places, rooms, zones)
      .filter((pin) => pin.roomId === roomId)
      .map((pin) => ({ ...pin, on: pin.id === furnitureId, name: places.find((p) => p.id === pin.id)?.name })),
  );
  const spots = $derived(
    places.filter((p) => p.roomId === roomId && (p.kind === "zone" || p.kind === "furniture" || p.kind === "container")),
  );

  function spotLabel(spot: Place) {
    return withinRoom([...spot.ancestors, { id: spot.id, name: spot.name, kind: spot.kind }]);
  }

  function pickLevel(id: string) {
    levelPick = id;
  }

  let addingSpot = $state(false);
  let spotName = $state("");
  let spotKind = $state<PlaceKind>("furniture");
  const spotParent = $derived(chosen && chosen.roomId === roomId && chosen.kind !== "level" ? chosen : room);

  async function addSpot() {
    const parent = spotParent;
    const kind = parent?.kind === "room" ? spotKind : "container";
    if (!parent || !spotName.trim()) return;
    try {
      const added = await api.createPlace({ parentId: parent.id, kind, name: spotName });
      places = await api.places();
      place = added.id;
      spotName = "";
      addingSpot = false;
      app.changed();
    } catch (e) {
      app.fail(e);
    }
  }

  // Fields.

  async function focusOn(elementId: string) {
    await tick();
    document.getElementById(elementId)?.focus();
  }

  function addBuiltin(key: Builtin) {
    menu = false;
    if (!shown.includes(key)) shown.push(key);
    focusOn(`field-${key}`);
  }

  function removeBuiltin(key: Builtin) {
    shown = shown.filter((k) => k !== key);
    if (key === "tags") {
      tags = [];
      tagDraft = "";
    } else {
      values[key] = "";
    }
  }

  function addCustom(kind: FieldKind) {
    menu = false;
    const uid = nextUid++;
    fields.push({ uid, label: "", kind, value: "" });
    focusOn(`custom-label-${uid}`);
  }

  function addTag() {
    const tag = tagDraft.trim().replace(/,$/, "").trim();
    if (tag && !tags.some((t) => t.toLowerCase() === tag.toLowerCase())) tags.push(tag);
    tagDraft = "";
  }

  function tagKeys(event: KeyboardEvent) {
    if (event.key === "Enter" || event.key === ",") {
      event.preventDefault();
      addTag();
    } else if (event.key === "Backspace" && !tagDraft && tags.length) {
      tags.pop();
    }
  }

  // Photos and files.

  const photos = $derived([
    ...(item?.photos ?? []).filter((p) => !dropped.includes(p.id)).map((p) => ({ key: p.id, url: api.fileUrl(p.path), saved: p })),
    ...newPhotos.map((p) => ({ key: p.path, url: p.url, saved: null as Attachment | null })),
  ]);
  const files = $derived([
    ...(item?.files ?? []).filter((f) => !dropped.includes(f.id)).map((f) => ({ key: f.id, name: f.fileName, saved: f })),
    ...newFiles.map((f) => ({ key: f.path, name: f.name, saved: null as Attachment | null })),
  ]);

  async function pick(kind: "photo" | "file") {
    menu = false;
    try {
      const picked = await api.pickFiles(kind);
      if (kind === "photo") newPhotos.push(...picked);
      else newFiles.push(...picked);
    } catch (e) {
      app.fail(e);
    }
  }

  function unpick(key: string, saved: Attachment | null) {
    if (saved) dropped.push(saved.id);
    newPhotos = newPhotos.filter((p) => p.path !== key);
    newFiles = newFiles.filter((f) => f.path !== key);
  }

  // Saving.

  async function save() {
    if (saving || !name.trim()) return;
    const has = (key: Builtin) => shown.includes(key);
    const priceCents = has("price") ? parseMoney(values.price) : null;
    if (Number.isNaN(priceCents)) {
      error = "Write the price as a number, like 1499 or 12.50.";
      return;
    }
    if (has("tags")) addTag();
    const input: ItemInput = {
      name,
      placeId: place,
      priceCents,
      currency: item?.currency ?? null,
      purchasedOn: has("bought") ? values.bought || null : null,
      purchasedFrom: has("from") ? values.from || null : null,
      serial: has("serial") ? values.serial || null : null,
      warrantyUntil: has("warranty") ? values.warranty || null : null,
      notes: has("notes") ? values.notes || null : null,
      tags: has("tags") ? [...tags] : [],
      fields: fields.map(({ label, kind, value }) => ({ label, kind, value })),
    };
    saving = true;
    error = "";
    let saved: Item;
    try {
      saved = item ? await source.updateItem(item.id, input) : await source.createItem(input);
    } catch (e) {
      error = errorMessage(e);
      saving = false;
      return;
    }
    // The item is saved; a photo that can't be copied doesn't undo that.
    try {
      for (const attachment of dropped) saved = await source.removeAttachment(attachment);
      if (newPhotos.length) saved = await source.attach(saved.id, "photo", newPhotos);
      if (newFiles.length) saved = await source.attach(saved.id, "file", newFiles);
    } catch (e) {
      app.fail(e);
    }
    app.changed();
    if (!item) app.toast(vault ? `Added ${saved.name} to the vault` : `Added ${saved.name}`);
    swap(source.itemPath(saved.id));
  }

  function cancel() {
    if (history.length > 1) history.back();
    else go(item ? source.itemPath(item.id) : source.backPath);
  }

  function onkeydown(event: KeyboardEvent) {
    const mod = modHeld(event);
    if (mod && (event.key === "Enter" || event.key.toLowerCase() === "s")) {
      event.preventDefault();
      save();
    } else if (event.key === "Escape" && menu) {
      event.preventDefault();
      menu = false;
    }
  }

  async function toggleMenu(event: MouseEvent) {
    if (menu) {
      menu = false;
      return;
    }
    const trigger = event.currentTarget as HTMLElement;
    menuUp = false;
    menuMax = undefined;
    menu = true;
    await tick();
    if (!menuEl) return;
    // Room between the button and the edges of the scrolling page.
    const button = trigger.getBoundingClientRect();
    const page = (menuEl.closest("main") ?? document.documentElement).getBoundingClientRect();
    const gap = 6 + 12;
    const below = page.bottom - button.bottom - gap;
    const above = button.top - page.top - gap;
    const height = menuEl.offsetHeight;
    menuUp = height > below && above > below;
    if (height > Math.max(above, below)) menuMax = Math.max(above, below);
  }

  function closeMenu(event: MouseEvent) {
    if (menu && !(event.target as Element).closest(".add-field")) menu = false;
  }
</script>

<svelte:window {onkeydown} onclick={closeMenu} />

<div class="screen">
  <div class="bar">
    <div class="start">
      <button class="back" onclick={cancel}><Icon name="back" />Cancel</button>
      {#if vault}<span class="in-vault mono"><Icon name="lock" size={13} stroke={2} />In the vault</span>{/if}
    </div>
    <div class="actions">
      {#if error}<p class="error" role="alert">{error}</p>{/if}
      <button
        class="btn primary"
        onclick={save}
        disabled={saving || !name.trim()}
        title="Save ({shortcut(['mod', 'enter'])})"
        aria-keyshortcuts="{ariaShortcut(['mod', 'enter'])} {ariaShortcut(['mod', 'S'])}">Save</button
      >
    </div>
  </div>

  {#if ready}
    <div class="columns">
      <form class="form" onsubmit={(e) => (e.preventDefault(), save())}>
        <div class="photos">
          {#each photos as photo (photo.key)}
            <div class="photo">
              <img src={photo.url} alt="" />
              <button type="button" class="remove" aria-label="Remove this photo" onclick={() => unpick(photo.key, photo.saved)}>
                <Icon name="close" size={12} />
              </button>
            </div>
          {/each}
          <button type="button" class="photo add" onclick={() => pick("photo")} aria-label="Add photos">
            <Icon name="photo" size={22} stroke={1.5} />
            {#if photos.length === 0}<span>Photos</span>{/if}
          </button>
        </div>

        <input class="name" bind:this={nameInput} bind:value={name} placeholder="What is it?" aria-label="Name" maxlength="200" />

        <div class="fields">
          {#each shown as key (key)}
            {@const label = BUILTINS.find((b) => b.key === key)!.label}
            <div class="field">
              <label class="field-label" for="field-{key}">{label}</label>
              {#if key === "price"}
                <span class="suffixed">
                  <input id="field-price" bind:value={values.price} inputmode="decimal" placeholder="0" class="mono" />
                  <span class="suffix mono">{item?.currency ?? currency}</span>
                </span>
              {:else if key === "bought" || key === "warranty"}
                <input id="field-{key}" type="date" bind:value={values[key]} class="mono" />
              {:else if key === "serial"}
                <input id="field-serial" bind:value={values.serial} class="mono" spellcheck="false" />
              {:else if key === "from"}
                <input id="field-from" bind:value={values.from} placeholder="Shop or person" />
              {:else if key === "notes"}
                <textarea id="field-notes" bind:value={values.notes} rows="3" placeholder="Charger is in the top drawer."></textarea>
              {:else}
                <div class="tags">
                  {#each tags as tag, i (tag)}
                    <span class="tag">
                      {tag}
                      <button type="button" aria-label="Remove tag {tag}" onclick={() => tags.splice(i, 1)}>
                        <Icon name="close" size={11} />
                      </button>
                    </span>
                  {/each}
                  <input
                    id="field-tags"
                    bind:value={tagDraft}
                    placeholder={tags.length ? "" : "Electronics, Work"}
                    onkeydown={tagKeys}
                    onblur={addTag}
                  />
                </div>
              {/if}
              <button type="button" class="drop" aria-label="Remove {label}" title="Remove {label}" onclick={() => removeBuiltin(key)}>
                <Icon name="close" size={13} />
              </button>
            </div>
          {/each}

          {#each fields as field (field.uid)}
            <div class="field custom">
              <input
                id="custom-label-{field.uid}"
                class="field-label"
                bind:value={field.label}
                placeholder="Name this field"
                aria-label="Field name"
                maxlength="60"
              />
              {#if field.kind === "date"}
                <input type="date" bind:value={field.value} class="mono" aria-label={field.label || "Date"} />
              {:else}
                <input
                  bind:value={field.value}
                  class:mono={field.kind === "number"}
                  inputmode={field.kind === "number" ? "decimal" : field.kind === "link" ? "url" : "text"}
                  placeholder={PLACEHOLDER[field.kind]}
                  aria-label={field.label || "Value"}
                />
              {/if}
              <button
                type="button"
                class="drop"
                aria-label="Remove {field.label || 'this field'}"
                title="Remove field"
                onclick={() => (fields = fields.filter((f) => f.uid !== field.uid))}
              >
                <Icon name="close" size={13} />
              </button>
            </div>
          {/each}

          {#if files.length}
            <div class="field">
              <span class="field-label">Files</span>
              <div class="files">
                {#each files as file (file.key)}
                  <span class="file">
                    <Icon name="file" size={14} />
                    <span class="file-name">{file.name}</span>
                    <button type="button" aria-label="Remove {file.name}" onclick={() => unpick(file.key, file.saved)}>
                      <Icon name="close" size={11} />
                    </button>
                  </span>
                {/each}
              </div>
            </div>
          {/if}
        </div>

        <div class="add-field">
          <button type="button" class="btn" aria-expanded={menu} onclick={toggleMenu}>
            <Icon name="plus" />Add field
          </button>
          {#if menu}
            <div class="menu" class:up={menuUp} role="menu" bind:this={menuEl} style:max-height={menuMax ? `${menuMax}px` : null}>
              {#if shown.length < BUILTINS.length}
                <div class="menu-label">Details</div>
                <div class="choices">
                  {#each BUILTINS.filter((b) => !shown.includes(b.key)) as builtin (builtin.key)}
                    <button type="button" role="menuitem" class="choice" onclick={() => addBuiltin(builtin.key)}>
                      {builtin.label}
                    </button>
                  {/each}
                </div>
              {/if}
              <div class="menu-label">Your own</div>
              {#each KINDS as k (k.kind)}
                <button type="button" role="menuitem" onclick={() => addCustom(k.kind)}>
                  {k.label}<span class="hint">{k.hint}</span>
                </button>
              {/each}
              <div class="menu-label">Files</div>
              <button type="button" role="menuitem" onclick={() => pick("file")}>
                Receipt, manual or other file<Icon name="file" size={14} />
              </button>
            </div>
          {/if}
        </div>
      </form>

      <section class="card where" aria-labelledby="where-label">
        <div class="where-head">
          <h2 id="where-label" class="label">Where it is</h2>
          {#if place}
            <button class="clear" onclick={() => (place = null)}>No place</button>
          {/if}
        </div>
        {#if levels.length > 1}
          <div class="levels" role="group" aria-label="Levels">
            {#each [...levels].reverse() as l (l.id)}
              <button class="chip" aria-pressed={l.id === levelId} onclick={() => pickLevel(l.id)}>{l.name}</button>
            {/each}
          </div>
        {/if}
        <div class="house">
          {#if rooms.length}
            <House
              {rooms}
              {zones}
              raised={chosen?.zoneId ? [chosen.zoneId] : roomId ? [roomId] : []}
              {pins}
              labels="all"
              focus={(roomId && chosen?.zoneId) || roomId}
              onpick={(id) => (place = id)}
              onpinpick={(id) => (place = id)}
              onzonepick={(id) => (place = id)}
            />
          {:else}
            <p class="none">No rooms here yet. Draw them with Edit plan on the home screen.</p>
          {/if}
        </div>
        <div class="picked">
          {#if chosen}
            <div class="path">{placeLabel([...chosen.ancestors, { id: chosen.id, name: chosen.name, kind: chosen.kind }])}</div>
          {:else}
            <div class="path faint">Tap a room</div>
          {/if}
        </div>
        {#if room}
          <div class="spots" role="group" aria-label="Spots in {room.name}">
            <button class="chip" aria-pressed={place === room.id} onclick={() => (place = room.id)}>Anywhere in {room.name}</button>
            {#each spots as spot (spot.id)}
              <button class="chip" aria-pressed={place === spot.id} onclick={() => (place = spot.id)}>{spotLabel(spot)}</button>
            {/each}
            {#if addingSpot}
              <span class="new-spot">
                {#if spotParent?.kind === "room"}
                  <span class="segmented" role="group" aria-label="Kind of spot">
                    <button aria-pressed={spotKind === "furniture"} onclick={() => (spotKind = "furniture")}>Furniture</button>
                    <button aria-pressed={spotKind === "container"} onclick={() => (spotKind = "container")}>Box or bag</button>
                  </span>
                {/if}
                <!-- svelte-ignore a11y_autofocus -->
                <input
                  bind:value={spotName}
                  autofocus
                  placeholder={spotParent?.kind === "room" ? "Like Shelf unit" : `Inside ${spotParent?.name}`}
                  aria-label="Name of the new spot"
                  onkeydown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addSpot();
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      addingSpot = false;
                    }
                  }}
                />
                <button class="btn" onclick={addSpot} disabled={!spotName.trim()}>Add</button>
              </span>
            {:else}
              <button class="chip new" onclick={() => (addingSpot = true)}><Icon name="plus" size={14} />New spot</button>
            {/if}
          </div>
        {/if}
      </section>
    </div>
  {/if}
</div>

<style>
  .start {
    display: flex;
    align-items: center;
    gap: 16px;
  }

  /* Says where this item is kept, in the vault's colours. */
  .in-vault {
    display: flex;
    align-items: center;
    gap: 6px;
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
    gap: 16px;
    width: 100%;
    padding: 16px 24px 8px;
  }

  .bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 16px;
  }

  .back {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-height: 32px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--muted);
    font-size: 14px;
  }

  .back:hover {
    color: var(--text);
  }

  .actions {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .error {
    font-size: 13px;
    color: var(--accent);
  }

  .columns {
    display: flex;
    flex-wrap: wrap;
    gap: 32px;
    align-items: flex-start;
  }

  .form {
    flex: 1 1 400px;
    max-width: 560px;
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .photos {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .photo {
    position: relative;
    width: 88px;
    height: 88px;
    border-radius: var(--radius);
    overflow: hidden;
    background: var(--surface-2);
  }

  .photo img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .photo.add {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
    border: 0;
    color: var(--faint);
    font-size: 12px;
  }

  .photo.add:hover {
    background: var(--surface-3);
    color: var(--text);
  }

  .remove {
    position: absolute;
    top: 4px;
    right: 4px;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    border: 0;
    border-radius: var(--radius-s);
    background: color-mix(in srgb, var(--bg) 80%, transparent);
    opacity: 0;
  }

  .photo:hover .remove,
  .remove:focus-visible {
    opacity: 1;
  }

  .name {
    width: 100%;
    padding: 0;
    border: 0;
    background: none;
    font-size: 30px;
    font-weight: 600;
    letter-spacing: -0.02em;
  }

  .name::placeholder {
    color: var(--surface-5);
  }

  .name:focus-visible {
    outline: none;
  }

  .fields {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .field {
    position: relative;
    display: grid;
    grid-template-columns: 140px 1fr 28px;
    align-items: center;
    gap: 12px;
    min-height: 48px;
    padding: 6px 6px 6px 14px;
    border-radius: var(--radius);
    background: var(--surface-2);
  }

  .field-label {
    font-size: 13px;
    color: var(--muted);
  }

  input.field-label {
    min-width: 0;
    height: 32px;
    padding: 0;
    border: 0;
    background: none;
  }

  input.field-label::placeholder {
    color: var(--faint);
  }

  .field input:not(.field-label),
  .field textarea {
    width: 100%;
    min-width: 0;
    height: 36px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--radius-s);
    background: var(--surface-3);
    font-size: 14px;
  }

  .field input:not(.field-label):focus-visible,
  .field textarea:focus-visible,
  .tags:focus-within {
    outline: none;
    background: var(--surface-4);
  }

  .tags:focus-within input:focus-visible {
    background: none;
  }

  input.field-label:focus-visible {
    outline: none;
    color: var(--text);
  }

  .field textarea {
    height: auto;
    padding: 8px 10px;
    resize: vertical;
  }

  .suffixed {
    position: relative;
    display: block;
  }

  .suffix {
    position: absolute;
    right: 10px;
    top: 50%;
    transform: translateY(-50%);
    font-size: 12px;
    color: var(--faint);
  }

  .drop {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border: 0;
    border-radius: var(--radius-s);
    background: transparent;
    color: var(--faint);
    opacity: 0;
  }

  .field:hover .drop,
  .field:focus-within .drop {
    opacity: 1;
  }

  .drop:hover {
    background: var(--surface-4);
    color: var(--text);
  }

  .tags {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    min-height: 36px;
    padding: 4px;
    border-radius: var(--radius-s);
    background: var(--surface-3);
  }

  .tags .tag {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 4px 4px 4px 8px;
    background: var(--surface-4);
  }

  .tags .tag button,
  .file button {
    display: flex;
    padding: 2px;
    border: 0;
    border-radius: 3px;
    background: none;
    color: var(--faint);
  }

  .tags .tag button:hover,
  .file button:hover {
    color: var(--text);
  }

  .field .tags input {
    flex: 1;
    min-width: 80px;
    height: 28px;
    background: none;
  }

  .files {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .file {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    font-size: 13px;
  }

  .file-name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .add-field {
    position: relative;
    align-self: flex-start;
  }

  .menu {
    position: absolute;
    z-index: 10;
    top: calc(100% + 6px);
    left: 0;
    width: 340px;
    padding: 6px;
    border-radius: var(--radius-l);
    background: var(--surface-3);
    box-shadow: 0 12px 32px color-mix(in srgb, var(--shadow) 50%, transparent);
    overflow-y: auto;
  }

  .menu.up {
    top: auto;
    bottom: calc(100% + 6px);
  }

  .menu-label {
    padding: 8px 8px 4px;
    font-size: 11px;
    color: var(--faint);
    font-family: var(--mono);
    text-transform: uppercase;
  }

  .choices {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    padding: 2px 4px 4px;
  }

  .menu .choices .choice {
    width: auto;
    min-height: 28px;
    padding: 0 10px;
    background: var(--surface-4);
  }

  .menu .choices .choice:hover {
    background: var(--surface-5);
  }

  .menu button {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    width: 100%;
    min-height: 32px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--radius-s);
    background: none;
    font-size: 13px;
    text-align: left;
  }

  .menu button:hover {
    background: var(--surface-4);
  }

  .hint {
    font-size: 12px;
    color: var(--faint);
  }

  .where {
    flex: 1 1 420px;
    min-width: 0;
    position: sticky;
    top: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 16px;
  }

  .where-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }

  .where-head h2 {
    font-weight: 400;
  }

  .clear {
    border: 0;
    background: none;
    color: var(--faint);
    font-size: 13px;
  }

  .clear:hover {
    color: var(--text);
  }

  .levels,
  .spots {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .house {
    height: clamp(240px, calc(100vh - 480px), 380px);
  }

  .none {
    padding: 40px 0;
    color: var(--faint);
    font-size: 13px;
    text-align: center;
  }

  .path {
    font-size: 16px;
    font-weight: 500;
  }

  .chip.new {
    gap: 6px;
    color: var(--faint);
  }

  .new-spot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }

  .new-spot input {
    height: 34px;
    width: 180px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--radius);
    background: var(--surface-3);
    font-size: 13px;
  }
</style>
