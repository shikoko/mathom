<script lang="ts">
  // The first steps beside the house once there are rooms, until the first
  // thing is added: what's done, what's next with a way to do it, and what
  // comes after.
  import { STEPS, firstRun } from "../firstRun.svelte";
  import { plural } from "../format";
  import { paths } from "../router.svelte";
  import Icon from "./Icon.svelte";

  let {
    rooms,
    holders,
    items,
    room,
    ondraw,
    compact = false,
  }: {
    rooms: number;
    /** Furniture and boxes. */
    holders: number;
    items: number;
    /** The home's only room, to put the first furniture in; with more, Places asks which. */
    room: string | null;
    /** Opens the plan, for a home with levels but no rooms yet. */
    ondraw: () => void;
    /** Short of room: what's done and what's to come lose their details. */
    compact?: boolean;
  } = $props();

  interface Progress {
    done: boolean;
    note: string;
    /** Where the step is done; drawing rooms opens the plan here instead. */
    href?: string;
    action?: string;
  }

  const steps = $derived(
    STEPS.map((step, n) => ({
      ...step,
      ...(
        [
          { done: rooms > 0, note: plural(rooms, "room") },
          { done: holders > 0, note: `${holders} placed`, href: paths.places(room), action: "Place them" },
          { done: items > 0, note: plural(items, "thing"), href: paths.add(), action: "Add a thing" },
        ] satisfies Progress[] as Progress[]
      )[n],
    })),
  );
  const done = $derived(steps.filter((s) => s.done).length);
  const next = $derived(steps.find((s) => !s.done));
</script>

<div class="first-steps">
  <div class="head">
    <h2 class="label">First steps <span class="count">{done} of {steps.length}</span></h2>
    <button class="hide" onclick={() => firstRun.hideSteps()}>Hide</button>
  </div>
  <ol>
    {#each steps as step (step.n)}
      <li class:done={step.done} class:next={step === next}>
        <span class="mark" aria-hidden="true">
          {#if step.done}
            <svg width="12" height="12" viewBox="0 0 12 12">
              <path
                d="M2.5 6.2 5 8.6l4.5-5"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          {:else}{step.n}{/if}
        </span>
        <div class="text">
          <span class="name">{step.name}{#if step.done}<span class="sr-only">, done</span>{/if}</span>
          {#if step.done}
            <span class="note">{step.note}</span>
          {:else if step === next || !compact}
            <p>{step.about}</p>
          {/if}
          {#if step === next}
            {#if step.href}
              <a class="btn primary go" href={step.href}>{step.action}<Icon name="chevron" size={14} /></a>
            {:else}
              <button class="btn primary go" onclick={ondraw}>Draw rooms<Icon name="chevron" size={14} /></button>
            {/if}
          {/if}
        </div>
      </li>
    {/each}
  </ol>
  {#if !compact}
    <p class="later">Totals, warranties ending soon and what you added last join Home with your first thing.</p>
  {/if}
</div>

<style>
  .first-steps {
    height: 100%;
    padding: 18px;
    display: flex;
    flex-direction: column;
    gap: 14px;
    overflow: hidden;
  }

  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .count {
    margin-left: 8px;
    color: var(--accent);
  }

  .hide {
    border: 0;
    padding: 0;
    background: none;
    font: inherit;
    font-size: 13px;
    color: var(--faint);
    cursor: pointer;
  }

  .hide:hover {
    color: var(--text);
  }

  ol {
    list-style: none;
    margin: 0 -10px;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  li {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    padding: 10px;
    border-radius: var(--radius);
    color: var(--faint);
  }

  li.next {
    padding: 14px 10px 16px;
    background: var(--surface-3);
    color: var(--muted);
  }

  .mark {
    width: 24px;
    height: 24px;
    flex: none;
    display: grid;
    place-items: center;
    border-radius: var(--radius-s);
    background: var(--surface-3);
    font-family: var(--mono);
    font-size: 10px;
    color: var(--muted);
  }

  .done .mark {
    background: var(--accent-floor);
    color: var(--accent);
  }

  .next .mark {
    background: var(--accent);
    color: var(--accent-ink);
  }

  .text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
    padding-top: 3px;
  }

  .name {
    font-size: 14px;
    line-height: 18px;
    color: var(--text-2);
  }

  .next .name {
    font-size: 15px;
    color: var(--text-strong);
  }

  .done .name {
    color: var(--muted);
  }

  .note {
    font-family: var(--mono);
    font-size: 11px;
    color: var(--faint);
  }

  p {
    font-size: 13px;
    line-height: 18px;
  }

  .later {
    margin-top: auto;
    color: var(--faint);
  }

  .go {
    height: 32px;
    margin-top: 8px;
    padding: 0 8px 0 12px;
    gap: 2px;
    font-size: 13px;
  }
</style>
