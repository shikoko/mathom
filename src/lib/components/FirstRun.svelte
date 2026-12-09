<script lang="ts">
  // Home before there are any rooms. First a welcome with the house on an
  // LED panel; "Get started" turns it into the three first steps, the first
  // of which opens the plan.
  import { cubicOut } from "svelte/easing";
  import { fade, fly } from "svelte/transition";
  import { STEPS, firstRun } from "../firstRun.svelte";
  import Icon from "./Icon.svelte";
  import LedHouse from "./LedHouse.svelte";
  import MiniPlan, { type MiniRoom } from "./MiniPlan.svelte";

  let {
    ondraw,
    onsample,
    loading = false,
  }: {
    /** Opens the plan to draw the first room. */
    ondraw: () => void;
    /** Loads the sample home to look around. */
    onsample: () => void;
    /** The sample is on its way. */
    loading?: boolean;
  } = $props();

  // A few rooms to explain each step with.
  const rect = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });
  const PLAN = [rect(0, 0, 200, 160), rect(200, 0, 140, 100), rect(200, 100, 140, 60), rect(0, 160, 180, 120)];
  const ART: { rooms: MiniRoom[]; pins?: { x: number; y: number; lit?: boolean }[]; tag?: string }[] = [
    { rooms: PLAN.map((r, n) => ({ rect: r, dashed: n === 3, lit: n === 3 })) },
    {
      rooms: PLAN.map((r) => ({ rect: r })),
      pins: [
        { x: 60, y: 50 },
        { x: 150, y: 120 },
        { x: 300, y: 40 },
        { x: 60, y: 240 },
      ],
    },
    { rooms: PLAN.map((r, n) => ({ rect: r, lit: n === 1 })), pins: [{ x: 270, y: 50, lit: true }], tag: "Passport" },
  ];
  const WAITING = ["", "After your rooms", "After that"];
</script>

<div class="first-run">
  {#if !firstRun.started}
    <div class="welcome" out:fade={{ duration: 200 }}>
      <div class="hero"><LedHouse /></div>
      <div class="copy">
        <h1>Never wonder where you put it</h1>
        <p>
          Draw your home's rooms, then the furniture and boxes in them. When you look for something, MATHOM lights
          up where it is.
        </p>
        <div class="actions">
          <button class="btn primary" onclick={() => firstRun.start()}>Get started</button>
          <button class="btn" onclick={onsample} disabled={loading}>Look around a sample home</button>
        </div>
      </div>
    </div>
  {:else}
    <div class="steps">
      <header in:fly={{ y: 12, duration: 350, delay: 150, easing: cubicOut }}>
        <p class="label">First steps <span class="count">0 of {STEPS.length} done</span></p>
        <h1>Let's put your home in MATHOM</h1>
        <p class="lead">Do them now or bit by bit. This list stays on Home until you're done.</p>
      </header>
      <ol>
        {#each STEPS as step, n (step.n)}
          <li class:current={n === 0} in:fly={{ y: 24, duration: 450, delay: 220 + n * 90, easing: cubicOut }}>
            <div class="art">
              <MiniPlan rooms={ART[n].rooms} pins={ART[n].pins} />
              {#if ART[n].tag}<span class="tag">{ART[n].tag}</span>{/if}
            </div>
            <span class="n">{step.n}</span>
            <h2>{step.name}</h2>
            <p>{step.about}</p>
            <div class="foot">
              {#if n === 0}
                <button class="btn primary" onclick={ondraw}><Icon name="plan" />Draw rooms</button>
              {:else}
                <span class="label">{WAITING[n]}</span>
              {/if}
            </div>
          </li>
        {/each}
      </ol>
      <p class="sample" in:fade={{ duration: 300, delay: 600 }}>
        Or <button class="link" onclick={onsample} disabled={loading}>look around a sample home</button> first.
      </p>
    </div>
  {/if}
</div>

<style>
  /* The welcome and the steps share one spot, so one can fade over the other. */
  .first-run {
    flex: 1;
    min-height: 0;
    display: grid;
  }

  .welcome,
  .steps {
    grid-area: 1 / 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    justify-content: center;
  }

  h1 {
    font-size: 28px;
    line-height: 36px;
    font-weight: 500;
    letter-spacing: -0.01em;
    color: var(--text-strong);
  }

  .welcome {
    align-items: center;
    gap: 8px;
    padding-bottom: 40px;
  }

  .hero {
    width: min(100%, 1100px);
    height: min(56vh, 560px);
    flex: 0 1 auto;
    min-height: 200px;
  }

  .copy {
    max-width: 520px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    text-align: center;
  }

  .copy p,
  .lead {
    font-size: 15px;
    line-height: 22px;
    color: var(--muted);
  }

  .actions {
    display: flex;
    gap: 10px;
    margin-top: 8px;
  }

  .steps {
    width: min(100%, 1120px);
    margin: 0 auto;
    padding-bottom: 40px;
    gap: 28px;
  }

  header {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .count {
    margin-left: 10px;
    color: var(--accent);
  }

  ol {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 12px;
  }

  li {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 20px;
    border-radius: var(--radius-l);
    background: var(--surface-1);
    color: var(--faint);
  }

  li.current {
    background: var(--surface-2);
    color: var(--muted);
  }

  .art {
    position: relative;
    height: clamp(100px, 18vh, 150px);
    margin-bottom: 10px;
    opacity: 0.55;
  }

  .current .art {
    opacity: 1;
  }

  .art .tag {
    position: absolute;
    right: 18%;
    top: 8%;
    padding: 4px 8px;
    border-radius: var(--radius-s);
    background: var(--surface-4);
    color: var(--text-strong);
    font-size: 12px;
  }

  .n {
    font-family: var(--mono);
    font-size: 12px;
    letter-spacing: 0.08em;
  }

  .current .n {
    color: var(--accent);
  }

  h2 {
    font-size: 17px;
    font-weight: 500;
    color: var(--text-2);
  }

  .current h2 {
    color: var(--text-strong);
  }

  li p {
    font-size: 14px;
    line-height: 20px;
    min-height: 40px;
  }

  .foot {
    display: flex;
    align-items: center;
    min-height: 36px;
    margin-top: 10px;
  }

  .sample {
    font-size: 14px;
    color: var(--muted);
  }

  .link {
    border: 0;
    padding: 0;
    background: none;
    font: inherit;
    color: var(--accent);
    cursor: pointer;
  }

  .link:hover:not(:disabled) {
    text-decoration: underline;
  }
</style>
