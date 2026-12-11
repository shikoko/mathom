<script lang="ts">
  // The theme being made, worn by a small copy of Home and the pieces the app
  // is built from: the house, cards, buttons, tags, a field, status lights
  // and the dock. Everything in it uses the real tokens. The house is yours
  // when you've drawn one, and a small sample when you haven't.
  import { onMount } from "svelte";
  import { api, type Place } from "../api";
  import Corners from "../components/Corners.svelte";
  import House from "../components/House.svelte";
  import Icon from "../components/Icon.svelte";
  import Logo from "../components/Logo.svelte";
  import { groundIndex, layoutPins, layoutRooms, levelsOf, type RoomShape } from "../plan";

  let { theme = "draft" }: { theme?: string } = $props();

  /** A small flat, for a home without rooms yet. */
  const SAMPLE: RoomShape[] = [
    { id: "living", name: "Living room", rect: { x: 0, y: 0, w: 280, h: 220 } },
    { id: "kitchen", name: "Kitchen", rect: { x: 280, y: 0, w: 180, h: 140 } },
    { id: "hall", name: "Hallway", rect: { x: 280, y: 140, w: 180, h: 80 } },
    { id: "office", name: "Office", rect: { x: 460, y: 0, w: 160, h: 220 } },
    { id: "bedroom", name: "Bedroom", rect: { x: 0, y: 220, w: 280, h: 180 } },
    { id: "bath", name: "Bathroom", rect: { x: 280, y: 220, w: 180, h: 180 } },
  ];

  let places = $state<Place[] | null>(null);
  onMount(async () => {
    places = await api.places().catch(() => []);
  });

  const levels = $derived(places ? levelsOf(places) : []);
  const own = $derived(places ? layoutRooms(places, levels.length ? levels[groundIndex(levels)].id : undefined) : []);
  const rooms = $derived(places === null ? [] : own.length ? own : SAMPLE);
  const raised = $derived(rooms.find((r) => r.name === "Office")?.id ?? rooms[0]?.id);
  const pins = $derived(own.length && places ? layoutPins(places, own).map((p) => ({ ...p, on: p.roomId === raised })) : []);
</script>

<div class="specimen" data-theme={theme}>
  <div class="bar">
    <Logo />
    <span class="date">Wednesday, December 9</span>
    <span class="grow"></span>
    <span class="inbox"><span class="lit"></span>Inbox <span class="count mono">1</span></span>
    <span class="pill"><Icon name="search" size={14} /> Where did I put…<span class="key mono">/</span></span>
    <button class="btn primary">Add item</button>
  </div>

  <div class="body">
    <div class="house">
      {#if rooms.length}
        <House {rooms} raised={raised ? [raised] : []} {pins} labels="all" />
      {/if}
      <div class="caption">
        <h2>Your home</h2>
        <p>12 items in 7 rooms · Tap a room to look inside</p>
      </div>
    </div>

    <div class="side">
      <div class="card">
        <span class="label">Totals</span>
        <div class="kv"><span class="label">Items</span><span class="mono big">12</span></div>
        <div class="kv"><span class="label">Rooms</span><span class="mono big">7</span></div>
      </div>
      <div class="card">
        <span class="label">Ending soon</span>
        <div class="row">
          <div><b>Cordless drill</b><span class="faint">Warranty · Garage</span></div>
          <span class="weeks mono">6<small>wk</small></span>
        </div>
        <div class="row">
          <div><b>Laptop</b><span class="faint">Warranty · Office</span></div>
          <span class="weeks mono">9<small>wk</small></span>
        </div>
      </div>
      <div class="card parts">
        <div class="buttons">
          <button class="btn primary">Save</button>
          <button class="btn">Cancel</button>
          <button class="btn danger">Delete</button>
        </div>
        <div class="tags">
          <span class="tag">Electronics</span>
          <span class="tag">Warranty</span>
          <span class="chip" aria-pressed="true">Office</span>
          <span class="chip">Garage</span>
        </div>
        <div class="lights mono">
          <span><i class="ok"></i>UP TO DATE</span>
          <span><i class="notice"></i>CHECK</span>
          <span><i class="danger"></i>FAILED</span>
        </div>
        <div class="field">
          <span class="label">Name</span>
          <span class="input">Cordless drill<i class="caret"></i></span>
        </div>
      </div>
    </div>
  </div>

  <div class="dock">
    <span class="tab on"><Corners arm={4} /><Icon name="home" size={14} /> Home</span>
    <span class="tab"><Icon name="list" size={14} /> Items</span>
    <span class="tab"><Icon name="search" size={14} /> Search</span>
  </div>
</div>

<style>
  .specimen {
    container-type: inline-size;
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    padding: 16px 18px 14px;
    border-radius: var(--radius-l);
    background: var(--bg);
    color: var(--text);
    overflow: hidden;
    transition: background 0.2s ease;
  }

  .bar {
    display: flex;
    align-items: center;
    gap: 12px;
    font-size: 13px;
  }

  .date {
    min-width: 0;
    overflow: hidden;
    color: var(--text-2);
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .grow {
    flex: 1;
  }

  .inbox {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 32px;
    padding: 0 10px;
    border-radius: var(--radius);
    background: var(--surface-2);
    color: var(--text-strong);
  }

  .lit {
    width: 6px;
    height: 6px;
    background: var(--accent);
  }

  .count {
    padding: 1px 5px;
    border-radius: 3px;
    background: var(--accent-floor);
    color: var(--accent);
    font-size: 11px;
  }

  .pill {
    flex: 0 1 220px;
    min-width: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    overflow: hidden;
    white-space: nowrap;
    height: 32px;
    padding: 0 10px;
    border-radius: var(--radius);
    background: var(--surface-2);
    color: var(--faint);
  }

  .key {
    margin-left: auto;
    padding: 0 5px;
    border-radius: 3px;
    background: var(--surface-4);
    font-size: 11px;
  }

  .bar .btn.primary {
    height: 32px;
  }

  .body {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 1fr 260px;
    gap: 14px;
    margin-top: 12px;
  }

  .house {
    position: relative;
    min-height: 0;
  }

  .caption {
    position: absolute;
    left: 4px;
    bottom: 4px;
  }

  .caption h2 {
    font-size: 18px;
    font-weight: 500;
    color: var(--text-strong);
  }

  .caption p {
    font-size: 12px;
    color: var(--muted);
  }

  .side {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-height: 0;
  }

  .card {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px 14px;
  }

  .kv,
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .big {
    font-size: 15px;
    color: var(--text-strong);
  }

  .row div {
    display: flex;
    flex-direction: column;
    font-size: 13px;
  }

  .row b {
    font-weight: 500;
    color: var(--text-strong);
  }

  .row .faint {
    font-size: 11px;
  }

  .weeks {
    font-size: 18px;
    color: var(--accent);
  }

  .weeks small {
    font-size: 10px;
    color: var(--muted);
  }

  .parts {
    gap: 10px;
  }

  .buttons,
  .tags,
  .lights {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .buttons .btn {
    height: 30px;
    padding: 0 10px;
    font-size: 12px;
  }

  .tags .chip {
    height: 24px;
    padding: 0 8px;
    font-size: 12px;
  }

  .lights {
    gap: 12px;
    font-size: 10px;
    letter-spacing: var(--caps);
    color: var(--muted);
  }

  .lights span {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .lights i {
    width: 6px;
    height: 6px;
  }

  .lights .ok {
    background: var(--ok);
  }

  .lights .notice {
    background: var(--notice);
  }

  .lights .danger {
    background: var(--danger);
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .input {
    display: flex;
    align-items: center;
    height: 32px;
    padding: 0 10px;
    border-radius: var(--radius-s);
    background: var(--surface-3);
    color: var(--text-strong);
    font-size: 13px;
  }

  .caret {
    width: 1px;
    height: 16px;
    margin-left: 1px;
    background: var(--accent);
  }

  /* In a narrow window the house has the preview to itself. */
  @container (max-width: 620px) {
    .body {
      grid-template-columns: 1fr;
    }

    .side,
    .pill,
    .date {
      display: none;
    }
  }

  .dock {
    display: flex;
    align-self: center;
    gap: 4px;
    margin-top: 10px;
    padding: 5px;
    border-radius: var(--radius-l);
    background: var(--surface-2);
    font-size: 12px;
    color: var(--muted);
  }

  .tab {
    position: relative;
    display: flex;
    align-items: center;
    gap: 6px;
    height: 30px;
    padding: 0 12px;
    border-radius: var(--radius);
  }

  .tab.on {
    background: var(--surface-3);
    color: var(--text-strong);
  }
</style>
