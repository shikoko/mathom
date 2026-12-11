<script lang="ts">
  // Every colour a theme sets, by what it's for. Six are picked (PICK); the
  // rest are worked out from them (AUTO) until one is set by hand (SET),
  // which can be undone. A colour changes with its swatch or by typing its
  // hex code.
  import { HEX } from "./colour";
  import { PICKED, type Base, type Token } from "./derive";
  import { maker } from "./maker.svelte";

  const GROUPS: { name: string; rows: [Token, string][] }[] = [
    {
      name: "Backgrounds",
      rows: [
        ["bg", "The window"],
        ["surface-1", "Sunk areas, empty states"],
        ["surface-2", "Cards, buttons, fields"],
        ["surface-3", "Under the pointer"],
        ["surface-4", "Chosen or pressed"],
        ["surface-5", "Lines and tracks"],
      ],
    },
    {
      name: "Text",
      rows: [
        ["text-strong", "Titles, what's chosen"],
        ["text", "Body text"],
        ["text-2", "Tags, notes"],
        ["muted", "Labels"],
        ["faint", "Hints, dates"],
        ["ghost", "Stand-ins for a missing photo"],
      ],
    },
    {
      name: "Accent",
      rows: [
        ["accent", "Chosen, primary buttons"],
        ["accent-ink", "Words on the accent"],
        ["accent-floor", "Badges, a chosen room's floor"],
        ["accent-wall", "A chosen room's walls"],
        ["accent-wall-dark", "…in shadow"],
      ],
    },
    {
      name: "Status",
      rows: [
        ["danger", "Deleting, errors"],
        ["ok", "Working, up to date"],
        ["notice", "Worth a look"],
      ],
    },
    {
      name: "The house",
      rows: [
        ["tile", "A room's floor"],
        ["tile-hover", "…under the pointer"],
        ["tile-wall", "A room's walls"],
        ["tile-wall-dark", "…in shadow"],
        ["tile-dot", "Dots on a floor"],
        ["grid-dot", "The plan's grid"],
        ["pin", "Furniture"],
      ],
    },
  ];

  const isPicked = (token: Token): token is keyof Base => (PICKED as string[]).includes(token);

  const kind = (token: Token) => (isPicked(token) ? "PICK" : token in maker.overrides ? "SET" : "AUTO");

  function change(token: Token, value: string) {
    if (isPicked(token)) maker.pick(token, value);
    else maker.set(token, value);
  }

  /** A typed hex code, with or without its #, or null when it isn't one. */
  function typed(text: string): string | null {
    const value = text.trim().replace(/^#?/, "#");
    if (HEX.test(value)) return value.toLowerCase();
    const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(value);
    return short ? `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`.toLowerCase() : null;
  }

  function typeHex(token: Token, input: HTMLInputElement) {
    const value = typed(input.value);
    if (value && value !== maker.tokens[token]) change(token, value);
    input.value = maker.tokens[token].toUpperCase();
  }

  function onHexKey(event: KeyboardEvent & { currentTarget: HTMLInputElement }) {
    if (event.key === "Enter") event.currentTarget.blur();
    else if (event.key === "Escape") {
      // Puts back what was there; the page doesn't close.
      event.preventDefault();
      event.currentTarget.value = "";
      event.currentTarget.blur();
    }
  }
</script>

<div class="sheet">
  {#each GROUPS as group (group.name)}
    <section aria-label={group.name}>
      <h3 class="label">{group.name}</h3>
      <div class="rows">
        {#each group.rows as [token, role] (token)}
          {@const k = kind(token)}
          {@const colour = maker.tokens[token]}
          <div class="row" class:auto={k === "AUTO"}>
            <label class="swatch" style:--colour={colour} title="Choose a colour for --{token}">
              <input type="color" value={colour} oninput={(e) => change(token, e.currentTarget.value)} aria-label="--{token}: {role}" />
            </label>
            <span class="token mono">--{token}</span>
            <span class="role" title={role}>{role}</span>
            <input
              class="hex mono"
              value={colour.toUpperCase()}
              aria-label="Hex code for --{token}"
              spellcheck="false"
              maxlength="7"
              onchange={(e) => typeHex(token, e.currentTarget)}
              onblur={(e) => typeHex(token, e.currentTarget)}
              onkeydown={onHexKey}
            />
            {#if k === "SET"}
              <button class="state set mono" title="Work it out from the picks again" onclick={() => maker.set(token, null)}>SET ×</button>
            {:else}
              <span class="state mono" class:pick={k === "PICK"} title={k === "PICK" ? "Picked: others are worked out from it" : "Worked out from the picks"}>{k}</span>
            {/if}
          </div>
        {/each}
      </div>
    </section>
  {/each}
</div>

<style>
  .sheet {
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  section {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .rows {
    display: flex;
    flex-direction: column;
    border-radius: var(--radius-l);
    background: var(--surface-2);
    overflow: hidden;
  }

  .row {
    display: grid;
    grid-template-columns: 22px 132px 1fr 70px 52px;
    align-items: center;
    gap: 12px;
    height: 34px;
    padding: 0 10px;
    font-size: 12px;
  }

  .row + .row {
    box-shadow: 0 -1px 0 var(--surface-1);
  }

  .row:hover {
    background: var(--surface-3);
  }

  .swatch {
    position: relative;
    width: 22px;
    height: 22px;
    border-radius: var(--radius-s);
    background: var(--colour);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text) 12%, transparent);
    cursor: pointer;
  }

  .swatch:focus-within {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .swatch input {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    opacity: 0;
    cursor: pointer;
  }

  .token {
    font-size: 11px;
    color: var(--text);
  }

  .role {
    overflow: hidden;
    color: var(--faint);
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .hex {
    width: 100%;
    height: 24px;
    padding: 0 6px;
    border: 0;
    border-radius: var(--radius-s);
    background: transparent;
    color: var(--text-2);
    font-size: 11px;
    text-transform: uppercase;
  }

  .hex:hover {
    background: var(--surface-1);
  }

  .hex:focus {
    outline: none;
    background: var(--surface-1);
    color: var(--text-strong);
  }

  .auto .hex,
  .auto .token {
    color: var(--muted);
  }

  .state {
    justify-self: end;
    padding: 2px 5px;
    border: 0;
    border-radius: 3px;
    background: var(--surface-1);
    color: var(--faint);
    font-size: 10px;
    letter-spacing: var(--caps);
  }

  .state.pick {
    background: var(--accent-floor);
    color: var(--accent);
  }

  .state.set {
    background: color-mix(in srgb, var(--notice) 16%, transparent);
    color: var(--notice);
  }

  .state.set:hover {
    background: color-mix(in srgb, var(--notice) 26%, transparent);
  }
</style>
