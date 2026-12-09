<script lang="ts">
  // The inbox: each scanned photo with a bracket round every thing the
  // assistant found, and a checklist beside it saying what each one is and
  // where it goes. Nothing becomes an item until it's ticked and added.
  import { onMount, untrack } from "svelte";
  import { api, errorMessage, type Detail, type Place, type Scan, type Suggestion } from "../api";
  import { app } from "../app.svelte";
  import { assistant } from "../assistant/assistant.svelte";
  import { anyModelName } from "../assistant/catalogue";
  import { inbox } from "../assistant/inbox.svelte";
  import PhotoBoxes from "../assistant/PhotoBoxes.svelte";
  import PlacePicker from "../assistant/PlacePicker.svelte";
  import Sure from "../assistant/Sure.svelte";
  import Tag from "../assistant/Tag.svelte";
  import Corners from "../components/Corners.svelte";
  import Icon from "../components/Icon.svelte";
  import { money, moneyInput, nameList, parseMoney, placeLabel, plural, shortDate } from "../format";
  import { drawn } from "../motion";
  import { paths, swap } from "../router.svelte";

  let { scanId = null }: { scanId?: string | null } = $props();

  let places = $state<Place[]>([]);

  onMount(() => {
    inbox.start();
    Promise.all([inbox.load(), api.places().then((p) => (places = p))])
      .catch(app.fail)
      .finally(drawn);
  });

  const scan = $derived<Scan | null>(inbox.scans.find((s) => s.id === scanId) ?? inbox.scans[0] ?? null);
  const suggestions = $derived(scan?.state === "done" ? scan.suggestions : []);

  /** Ticked or not, by suggestion; unset ones follow what the assistant thought. */
  let ticks = $state<Record<string, boolean>>({});
  const ticked = (id: string) => {
    const s = suggestions.find((x) => x.id === id);
    return ticks[id] ?? (!!s && !s.leaveOut && s.sure > 1);
  };
  let selected = $state<string | null>(null);
  let hovered = $state<string | null>(null);
  let busy = $state(false);

  interface Draft {
    id: string;
    name: string;
    price: string;
    details: Detail[];
  }
  let draft = $state<Draft | null>(null);
  let picking = $state<{ ids: string[]; what: string; current: string | null } | null>(null);

  // Another photo starts with nothing open.
  $effect(() => {
    void scan?.id;
    untrack(() => {
      selected = null;
      draft = null;
      picking = null;
    });
  });

  const adding = $derived(suggestions.filter((s) => ticked(s.id)));
  const rooms = $derived([
    ...new Set(adding.map((s) => s.placePath.find((c) => c.kind === "room")?.name).filter((n): n is string => !!n)),
  ]);
  const addLabel = $derived.by(() => {
    const n = adding.length;
    if (n === 0) return "Tick what to add";
    if (rooms.length === 0) return `Add ${plural(n, "thing")}`;
    if (rooms.length <= 2) return `Add ${n} to ${nameList(rooms)}`;
    return `Add ${plural(n, "thing")} to ${rooms.length} rooms`;
  });
  const toCheck = $derived(suggestions.filter((s) => s.ask).length);

  /** On a receipt, where and when it was bought, which each thing added from it keeps. */
  const receipt = $derived.by(() => {
    if (scan?.kind !== "receipt") return null;
    const date = scan.boughtOn && shortDate(scan.boughtOn);
    const bought = [scan.shop && `at ${scan.shop}`, date && `on ${date}`].filter(Boolean).join(" ");
    const kept = ["this receipt", scan.shop && "the shop", date && "the date"].filter((k): k is string => !!k);
    return {
      bought: [date, scan.shop && `at ${scan.shop}`].filter(Boolean).join(" "),
      note: `${bought ? `Bought ${bought}. ` : ""}Each thing you add keeps ${nameList(kept)}.`,
    };
  });

  function time(iso: string): string {
    return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  function price(s: Suggestion): string {
    if (s.priceCents === null) return "";
    return `${s.priceSeen ? "" : "≈ "}${money(s.priceCents, s.currency)}`;
  }

  function tabName(s: Scan): string {
    return s.title ?? s.fileName;
  }

  async function scanMore() {
    const picked = await api.pickPhotosToScan();
    if (picked.length === 0) return;
    const first = await inbox.scan(picked);
    if (first) swap(paths.inbox(first));
  }

  function toggle(s: Suggestion) {
    ticks[s.id] = !ticked(s.id);
  }

  function select(id: string) {
    selected = selected === id ? null : id;
    if (draft && draft.id !== selected) draft = null;
    const row = document.getElementById(`suggestion-${id}`);
    row?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  function edit(s: Suggestion) {
    draft = { id: s.id, name: s.name, price: moneyInput(s.priceCents), details: s.details.map((d) => ({ ...d })) };
  }

  function input(s: Suggestion, changes: Partial<{ name: string; placeId: string | null; priceCents: number | null; details: Detail[] }>) {
    return { name: s.name, placeId: s.placeId, priceCents: s.priceCents, details: s.details, ...changes };
  }

  async function save(s: Suggestion) {
    if (!draft) return;
    const cents = parseMoney(draft.price);
    if (Number.isNaN(cents)) {
      app.toast("The price should be a number, like 45 or 12.50.");
      return;
    }
    // A detail that was changed is no longer the assistant's guess.
    const details = draft.details.map((d) => {
      const before = s.details.find((b) => b.label === d.label);
      return before && before.value === d.value ? d : { ...d, seen: true };
    });
    busy = true;
    try {
      inbox.put(await api.editSuggestion(s.id, input(s, { name: draft.name, priceCents: cents, details })));
      draft = null;
    } catch (error) {
      app.fail(error);
    } finally {
      busy = false;
    }
  }

  function pickFor(s: Suggestion) {
    picking = { ids: [s.id], what: `the ${s.name.toLowerCase()}`, current: s.placeId };
  }

  function pickForAll() {
    const ids = adding.map((s) => s.id);
    if (ids.length === 0) return;
    const shared = new Set(adding.map((s) => s.placeId));
    picking = {
      ids,
      what: ids.length === 1 ? `the ${adding[0].name.toLowerCase()}` : `the ${ids.length} ticked things`,
      current: shared.size === 1 ? adding[0].placeId : null,
    };
  }

  async function put(placeId: string | null) {
    if (!picking || !scan) return;
    const ids = picking.ids;
    picking = null;
    busy = true;
    try {
      let latest: Scan | null = null;
      for (const id of ids) {
        const s = (latest ?? scan).suggestions.find((x) => x.id === id);
        if (s) latest = await api.editSuggestion(id, input(s, { placeId }));
      }
      if (latest) inbox.put(latest);
    } catch (error) {
      app.fail(error);
    } finally {
      busy = false;
    }
  }

  /** Where to go once this photo is done: the next one, or the empty inbox. */
  function next(after: Scan): string {
    const i = inbox.scans.findIndex((s) => s.id === after.id);
    const other = inbox.scans[i + 1] ?? inbox.scans[i - 1] ?? null;
    return paths.inbox(other?.id ?? null);
  }

  async function settle() {
    if (!scan || busy) return;
    const target = scan;
    const add = adding.map((s) => s.id);
    busy = true;
    try {
      const ids = await api.settleScan(target.id, add);
      const where = rooms.length && rooms.length <= 2 ? ` to ${nameList(rooms)}` : "";
      const go = next(target);
      inbox.drop(target.id);
      app.changed();
      app.toast(ids.length ? `Added ${plural(ids.length, "thing")}${where}.` : `Done with ${target.fileName}. Nothing was added.`);
      swap(go);
    } catch (error) {
      app.fail(error);
    } finally {
      busy = false;
    }
  }

  async function discard(target: Scan) {
    busy = true;
    try {
      await api.deleteScan(target.id);
      const go = next(target);
      inbox.drop(target.id);
      app.toast(`Took ${target.fileName} out of the inbox.`);
      swap(go);
    } catch (error) {
      app.fail(error);
    } finally {
      busy = false;
    }
  }

  async function again(target: Scan) {
    try {
      inbox.put(await api.rescan(target.id));
    } catch (error) {
      app.toast(errorMessage(error));
    }
  }
</script>

<div class="screen">
  <div class="top">
    <h1>Inbox</h1>
    {#if inbox.scans.length}
      <nav class="tabs" aria-label="Scanned photos">
        {#each inbox.scans as s (s.id)}
          <a href={paths.inbox(s.id)} class="tab" aria-current={s.id === scan?.id ? "page" : undefined} title={s.fileName}>
            <img src={api.fileUrl(s.photo)} alt="" />
            <span class="tab-name">{tabName(s)}</span>
            {#if s.state === "scanning"}
              <span class="led looking" aria-label="Scanning"></span>
            {:else if s.state === "failed"}
              <span class="led failed" aria-label="Didn't work"></span>
            {:else}
              <span class="mono n">{s.suggestions.length}</span>
            {/if}
          </a>
        {/each}
      </nav>
    {/if}
    <div class="actions">
      {#if assistant.settings?.on}
        <button class="btn" onclick={scanMore}><Icon name="plus" size={15} /> Scan photos</button>
      {:else if assistant.settings}
        <a class="btn" href={paths.settings("assistant")}>Turn on the assistant</a>
      {/if}
    </div>
  </div>

  {#if !scan}
    {#if inbox.loaded}
      <div class="empty-box">
        <Corners arm={18} />
        <span class="mono quiet"><span class="led"></span> NOTHING TO CHECK</span>
        <h2>Scan photos of your things</h2>
        <p>
          {#if assistant.settings?.on}
            Drop photos anywhere in MATHOM, or pick some. The assistant lists what's on each one and where it goes, and
            you check it all before anything is added.
          {:else}
            Turn on the assistant in Settings, then drop photos anywhere in MATHOM. It lists what's on each one and
            where it goes, and you check it all before anything is added.
          {/if}
        </p>
        {#if assistant.settings?.on}
          <button class="btn primary" onclick={scanMore}>Scan photos</button>
        {:else}
          <a class="btn primary" href={paths.settings("assistant")}>Set up the assistant</a>
        {/if}
      </div>
    {/if}
  {:else}
    <div class="body">
      <div class="stage">
        {#if picking}
          <PlacePicker {places} what={picking.what} current={picking.current} onpick={put} oncancel={() => (picking = null)} />
        {:else}
          <div class="photo-holder" style:--ratio={scan.width / scan.height}>
            <div class="framed">
              <PhotoBoxes {scan} {selected} {hovered} {ticked} onselect={select} onhover={(id) => (hovered = id)} />
              <div class="readout mono">
                {#if scan.state === "scanning"}
                  <span class="led looking"></span> LOOKING
                  {#if assistant.settings?.model}· {anyModelName(assistant.settings.model).toUpperCase()}{/if}
                {:else if scan.state === "failed"}
                  <span class="led failed"></span> NOT SCANNED
                {:else}
                  <span class="led good"></span>
                  {suggestions.length} FOUND{#if toCheck}&nbsp;· <span class="check">{toCheck} TO CHECK</span>{/if}
                  {#if scan.model}· {anyModelName(scan.model).toUpperCase()}{/if}
                  {#if scan.millis}· {(scan.millis / 1000).toFixed(1)} S{/if}
                {/if}
                <span class="spacer"></span>
                <span class="file">{scan.fileName.toUpperCase()} · {time(scan.createdAt)}</span>
              </div>
              {#if scan.state === "failed"}
                <div class="trouble card">
                  <span class="mono failed-word"><span class="led failed"></span> DIDN'T WORK</span>
                  <p>{scan.error ?? "Something went wrong."}</p>
                  <div class="buttons">
                    <button class="btn primary" onclick={() => again(scan)}>Scan again</button>
                    <button class="btn" onclick={() => discard(scan)} disabled={busy}>Remove</button>
                  </div>
                </div>
              {/if}
            </div>
          </div>
        {/if}
      </div>

      <aside class="side">
        {#if scan.state === "scanning"}
          <div class="waiting">
            <span class="mono quiet"><span class="led looking"></span> LOOKING AT THE PHOTO</span>
            <p>This takes a few seconds with a provider, and longer on this computer. You can carry on meanwhile.</p>
          </div>
        {:else if scan.state === "failed"}
          <div class="waiting">
            <p>Nothing was found because the scan didn't finish.</p>
          </div>
        {:else if suggestions.length === 0}
          <div class="waiting">
            <p>The assistant didn't find anything to add on this photo.</p>
            <button class="btn" onclick={() => discard(scan)} disabled={busy}>Remove it</button>
          </div>
        {:else}
          <div class="side-head">
            <span class="label">{scan.title ?? "Found"}</span>
            <button class="chip all" onclick={pickForAll} disabled={adding.length === 0 || busy}>
              <Icon name="pin" size={13} /> Put ticked in… <Icon name="chevron" size={12} />
            </button>
          </div>
          {#if receipt}
            <p class="receipt">{receipt.note}</p>
          {/if}
          <div class="list">
            {#each suggestions as s, i (s.id)}
              {@const on = ticked(s.id)}
              {@const open = selected === s.id}
              <div
                id="suggestion-{s.id}"
                class="row"
                class:selected={open}
                class:lit={hovered === s.id}
                class:off={!on}
                class:check={s.sure === 1}
                role="presentation"
                onpointerenter={() => (hovered = s.id)}
                onpointerleave={() => (hovered = null)}
              >
                <div class="line">
                  <button
                    class="tick"
                    class:on
                    onclick={() => toggle(s)}
                    aria-label={on ? `Leave out ${s.name}` : `Add ${s.name}`}
                    aria-pressed={on}
                  ></button>
                  <button class="name" onclick={() => select(s.id)} aria-expanded={open}>
                    <span class="n mono">{s.sure === 1 ? "??" : String(i + 1).padStart(2, "0")}</span>
                    <span class="text">
                      <span class="title">{s.name}</span>
                      {#if s.ask}
                        <span class="ask">{s.ask}</span>
                      {:else}
                        <span class="sub">{placeLabel(s.placePath, "No place yet")}</span>
                      {/if}
                    </span>
                    <span class="price mono">{price(s)}</span>
                  </button>
                </div>
                {#if open}
                  <div class="detail">
                    {#if draft?.id === s.id}
                      <label class="field edit">
                        <span class="k">Name</span>
                        <input bind:value={draft.name} />
                      </label>
                      {#each draft.details as d, n (n)}
                        <label class="field edit">
                          <span class="k">{d.label}</span>
                          <input bind:value={d.value} />
                        </label>
                      {/each}
                      <label class="field edit">
                        <span class="k">Price</span>
                        <input class="mono" bind:value={draft.price} inputmode="decimal" placeholder={s.currency} />
                      </label>
                      <div class="buttons">
                        <button class="btn primary" onclick={() => save(s)} disabled={busy || !draft.name.trim()}>Save</button>
                        <button class="btn" onclick={() => (draft = null)}>Cancel</button>
                      </div>
                    {:else}
                      {#each s.details as d (d.label)}
                        <div class="field">
                          <span class="k">{d.label}</span>
                          <span class="v" class:guess={!d.seen}>{d.value}</span>
                          <Tag seen={d.seen} />
                        </div>
                      {/each}
                      <div class="field">
                        <span class="k">Price</span>
                        {#if s.priceCents === null}
                          <span class="v none">Not known</span>
                        {:else}
                          <span class="v mono" class:guess={!s.priceSeen}>{money(s.priceCents, s.currency)}</span>
                          <Tag seen={s.priceSeen} />
                        {/if}
                      </div>
                      {#if receipt?.bought}
                        <div class="field">
                          <span class="k">Bought</span>
                          <span class="v">{receipt.bought}</span>
                          <Tag seen />
                        </div>
                      {/if}
                      {#if s.tag}
                        <div class="field">
                          <span class="k">Kind</span>
                          <span class="v">{s.tag}</span>
                        </div>
                      {/if}
                      <div class="field">
                        <span class="k">Where</span>
                        <button class="v where" onclick={() => pickFor(s)} title="Pick on the house">
                          {placeLabel(s.placePath, "No place yet")}
                          <Icon name="chevron" size={12} />
                        </button>
                      </div>
                      {#if s.placeWhy}<div class="note">{s.placeWhy}</div>{/if}
                      <div class="field">
                        <span class="k">Sure</span>
                        <Sure sure={s.sure} />
                        <span class="sure-word">{["", "Not sure what it is", "Fairly sure", "Sure"][s.sure]}</span>
                      </div>
                      <div class="buttons">
                        <button class="btn" onclick={() => edit(s)}>Edit</button>
                        <button class="btn" onclick={() => pickFor(s)}>Change where</button>
                      </div>
                    {/if}
                  </div>
                {/if}
              </div>
            {/each}
          </div>
          <div class="foot">
            <button class="btn primary wide" onclick={settle} disabled={busy}>
              {adding.length ? addLabel : "Done, add nothing"}
            </button>
            <span class="mono hint">
              {suggestions.length - adding.length} LEFT OUT ·
              <button class="link" onclick={() => discard(scan)} disabled={busy}>REMOVE PHOTO</button>
            </span>
          </div>
        {/if}
      </aside>
    </div>
  {/if}
</div>

<style>
  .screen {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding: 20px 24px 12px;
  }

  .top {
    display: flex;
    align-items: center;
    gap: 20px;
    min-width: 0;
  }

  h1 {
    font-size: 30px;
    font-weight: 600;
    letter-spacing: -0.02em;
  }

  .tabs {
    flex: 1;
    min-width: 0;
    display: flex;
    gap: 4px;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .tab {
    flex: none;
    display: flex;
    align-items: center;
    gap: 8px;
    max-width: 220px;
    height: 36px;
    padding: 0 10px 0 4px;
    border-radius: var(--radius);
    color: var(--muted);
    font-size: 13px;
  }

  .tab:hover {
    background: var(--surface-2);
  }

  .tab[aria-current="page"] {
    background: var(--surface-3);
    color: var(--text-strong);
  }

  .tab img {
    width: 28px;
    height: 28px;
    flex: none;
    border-radius: var(--radius-s);
    object-fit: cover;
  }

  .tab-name {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .tab .n {
    font-size: 11px;
    color: var(--faint);
  }

  .tab[aria-current="page"] .n {
    color: var(--accent);
  }

  .actions {
    margin-left: auto;
    display: flex;
    gap: 8px;
  }

  .actions .btn {
    gap: 6px;
  }

  .led {
    display: inline-block;
    flex: none;
    width: 6px;
    height: 6px;
    background: var(--surface-5);
  }

  .led.good {
    background: var(--ok);
    box-shadow: 0 0 8px var(--ok);
  }

  .led.looking {
    background: var(--accent);
    box-shadow: 0 0 8px var(--accent);
    animation: blink 0.6s steps(2) infinite;
  }

  .led.failed {
    background: var(--danger);
    box-shadow: 0 0 8px var(--danger);
  }

  @keyframes blink {
    50% {
      opacity: 0.2;
    }
  }

  .empty-box {
    position: relative;
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    margin-bottom: 12px;
    text-align: center;
  }

  .empty-box h2 {
    font-size: 26px;
    font-weight: 600;
    letter-spacing: -0.02em;
    color: var(--text-strong);
  }

  .empty-box p {
    max-width: 460px;
    font-size: 14px;
    color: var(--muted);
  }

  .empty-box .btn {
    margin-top: 8px;
  }

  .quiet {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 11px;
    letter-spacing: 0.08em;
    color: var(--faint);
  }

  .body {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 380px;
    gap: 16px;
  }

  .stage {
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .photo-holder {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
    align-items: flex-start;
    justify-content: center;
    container-type: size;
  }

  /* The photo as big as fits with its readout under it, keeping its shape. */
  .framed {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: min(100cqw, calc((100cqh - 26px) * var(--ratio, 1.5)));
  }

  .framed > :global(.photo) {
    width: 100%;
  }

  .trouble {
    position: absolute;
    top: calc(50% - 13px);
    left: 50%;
    translate: -50% -50%;
    display: flex;
    flex-direction: column;
    gap: 10px;
    max-width: 380px;
    padding: 18px 20px;
  }

  .failed-word {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 11px;
    letter-spacing: 0.08em;
    color: var(--danger);
  }

  .trouble p {
    font-size: 14px;
    color: var(--text);
  }

  .readout {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 16px;
    font-size: 11px;
    letter-spacing: 0.06em;
    color: var(--faint);
    white-space: nowrap;
  }

  .file {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .readout .check {
    color: var(--notice);
  }

  .spacer {
    flex: 1;
  }

  .side {
    min-height: 0;
    display: flex;
    flex-direction: column;
    border-radius: var(--radius-l);
    background: var(--surface-1);
  }

  .waiting {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
    padding: 18px 16px;
    font-size: 13.5px;
    color: var(--muted);
  }

  .side-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 12px 12px 8px 16px;
  }

  .side-head .label {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .receipt {
    margin: 0;
    padding: 0 16px 10px;
    font-size: 12.5px;
    color: var(--muted);
  }

  .all {
    flex: none;
    height: 30px;
    gap: 6px;
    background: var(--surface-3);
    color: var(--text);
    font-size: 12.5px;
  }

  .list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 0 6px;
  }

  .row {
    border-radius: var(--radius);
    animation: rise 240ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
  }

  .row.lit,
  .row.selected {
    background: var(--surface-2);
  }

  .line {
    display: flex;
    align-items: center;
    gap: 4px;
    padding-left: 8px;
  }

  .tick {
    flex: none;
    width: 16px;
    height: 16px;
    padding: 0;
    border: 0;
    border-radius: 3px;
    background: var(--surface-4);
  }

  .tick.on {
    background: var(--accent-floor);
    box-shadow:
      inset 0 0 0 4px var(--accent-floor),
      inset 0 0 0 8px var(--accent);
  }

  .name {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 10px 8px 8px;
    border: 0;
    background: transparent;
    text-align: left;
  }

  .n {
    font-size: 11px;
    color: var(--faint);
  }

  .selected .n,
  .lit .n {
    color: var(--accent);
  }

  .check .n {
    color: var(--notice);
  }

  .text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .title {
    font-size: 13.5px;
    font-weight: 500;
    color: var(--text);
  }

  .off .title {
    color: var(--faint);
  }

  .sub,
  .ask {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-size: 11.5px;
    color: var(--faint);
  }

  .ask {
    color: var(--notice);
  }

  .price {
    font-size: 12px;
    color: var(--text-2);
  }

  .off .price {
    color: var(--faint);
  }

  .detail {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 0 12px 12px 58px;
  }

  .field {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 26px;
    font-size: 12.5px;
  }

  .k {
    width: 64px;
    flex: none;
    font-size: 11.5px;
    color: var(--faint);
  }

  .v {
    color: var(--text-strong);
  }

  .v.guess {
    color: var(--text-2);
    text-decoration: underline dotted var(--surface-5);
    text-underline-offset: 4px;
  }

  .v.none {
    color: var(--faint);
  }

  .where {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 6px;
    margin-left: -6px;
    border: 0;
    border-radius: var(--radius-s);
    background: transparent;
    font-size: 12.5px;
    text-align: left;
  }

  .where:hover {
    background: var(--surface-3);
  }

  .sure-word {
    font-size: 11.5px;
    color: var(--faint);
  }

  .note {
    margin: -4px 0 2px 72px;
    font-size: 11px;
    color: var(--faint);
  }

  .edit input {
    flex: 1;
    min-width: 0;
    height: 28px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--radius-s);
    background: var(--surface-3);
    color: var(--text-strong);
    font-size: 12.5px;
  }

  .buttons {
    display: flex;
    gap: 6px;
    margin-top: 8px;
  }

  .detail .buttons .btn {
    height: 30px;
    padding: 0 10px;
    background: var(--surface-3);
    font-size: 12px;
  }

  .detail .buttons .btn.primary {
    background: var(--accent);
  }

  .foot {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 12px;
  }

  .wide {
    width: 100%;
  }

  .hint {
    font-size: 10.5px;
    letter-spacing: 0.06em;
    color: var(--faint);
  }

  .link {
    padding: 0;
    border: 0;
    background: none;
    color: var(--muted);
    font: inherit;
    letter-spacing: inherit;
  }

  .link:hover {
    color: var(--text-strong);
  }

  @keyframes rise {
    from {
      opacity: 0;
      transform: translateY(6px);
    }
  }
</style>
