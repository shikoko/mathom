<script lang="ts">
  // Rediscover: one of your things at a time, photo first, with where it is
  // and how long you've had it. The next one comes in square by square. The
  // core picks a different handful every day.
  import { api, type ItemSummary } from "../api";
  import { monoWidth, textWidth } from "../fit";
  import { parseDate, roomName, withinRoom } from "../format";
  import { paths } from "../router.svelte";
  import { reduced, ticker } from "./motion.svelte";
  import type { WidgetProps } from "./types";
  import Widget from "./Widget.svelte";

  let { stats, box }: WidgetProps = $props();

  const EVERY = 8000;
  const tick = ticker(EVERY);
  const photos = $derived((stats?.photos ?? []).filter((i) => i.cover));
  const shown = $derived(photos.length ? photos[tick.n % photos.length] : null);

  // The photo underneath catches up once the squares have covered it.
  let under = $state<string | null>(null);
  $effect(() => {
    const id = shown?.id;
    if (!id) return;
    if (reduced || under === null || !photos.some((i) => i.id === under)) {
      under = id;
      return;
    }
    const t = setTimeout(() => (under = id), 1000);
    return () => clearTimeout(t);
  });
  const below = $derived(photos.find((i) => i.id === under) ?? shown);

  // Every photo loaded up front, so the squares never come in empty.
  $effect(() => {
    for (const item of photos) new Image().src = src(item);
  });

  const COLS = 12;
  const ROWS = 9;
  const delays = Array.from({ length: COLS * ROWS }, () => Math.random() * 720);
  const src = (item: ItemSummary) => api.fileUrl(item.cover!);

  /** How long it's been yours: "Yours for 7 months", or "7 months" where that doesn't fit. */
  function owned(item: ItemSummary): string {
    const since = item.purchasedOn ?? item.createdAt.slice(0, 10);
    const months = Math.round((Date.now() - parseDate(since).getTime()) / (30.44 * 86_400_000));
    const verb = item.purchasedOn ? "Yours" : "Here";
    if (months < 1) return item.purchasedOn ? "Bought this month" : "Added this month";
    const time = months < 18 ? `${months} month${months === 1 ? "" : "s"}` : `${Math.round(months / 12)} years`;
    const long = `${verb} for ${time}`;
    return monoWidth(long, 11) <= box.width - 36 ? long : time;
  }
  const where = (item: ItemSummary) =>
    [roomName(item.placePath), withinRoom(item.placePath)].filter(Boolean).join(" › ") || "No place yet";

  /**
   * What fits over the photo, most wanted first: the name, where it is, the
   * rest of a long name, the widget's own name at the top, how long it's
   * been yours.
   */
  const fit = $derived.by(() => {
    const two = !!shown && textWidth(shown.name, 17, 500) > box.width - 36;
    let room = box.height - 32;
    const take = (h: number) => (room >= h ? ((room -= h), true) : false);
    take(21);
    const place = take(17);
    const lines = two && take(21) ? 2 : 1;
    const label = take(22);
    const since = take(20);
    return { place, label, lines, since };
  });
</script>

{#if shown && below}
  <Widget name="Rediscover" bleed>
    <a class="frame" href={paths.item(shown.id)}>
      {#key below.id}
        <img class="base" src={src(below)} alt="" />
      {/key}
      {#if below.id !== shown.id}
        {#key shown.id}
          <div class="dissolve" aria-hidden="true">
            {#each delays as d, n (n)}
              {@const c = n % COLS}
              {@const r = Math.floor(n / COLS)}
              <span
                style:left="{(c / COLS) * 100}%"
                style:top="{(r / ROWS) * 100}%"
                style:width="{100 / COLS + 0.2}%"
                style:height="{100 / ROWS + 0.2}%"
                style:animation-delay="{d}ms"
              >
                <img
                  src={src(shown)}
                  alt=""
                  style:width="{box.width}px"
                  style:height="{box.height}px"
                  style:left="{-(c / COLS) * box.width}px"
                  style:top="{-(r / ROWS) * box.height}px"
                />
              </span>
            {/each}
          </div>
        {/key}
      {/if}
      <div class="shade"></div>
      {#if fit.label}<h2 class="label top one-line">Rediscover</h2>{/if}
      {#key shown.id}
        <div class="about">
          <div class="name few-lines" style:--lines={fit.lines}>{shown.name}</div>
          {#if fit.place}<div class="where one-line">{where(shown)}</div>{/if}
          {#if fit.since}<div class="since mono one-line">{owned(shown)}</div>{/if}
        </div>
        {#if photos.length > 1}<i class="progress" style:animation-duration="{EVERY}ms"></i>{/if}
      {/key}
    </a>
  </Widget>
{:else}
  <Widget name="Rediscover">
    <p class="none">Things you photograph turn up here, a few each day.</p>
  </Widget>
{/if}

<style>
  .frame {
    position: relative;
    display: block;
    height: 100%;
    overflow: hidden;
    border-radius: inherit;
  }

  .base {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    animation: drift 9s ease-out both;
  }

  .dissolve span {
    position: absolute;
    overflow: hidden;
    opacity: 0;
    animation: cell 80ms steps(1) both;
  }

  .dissolve img {
    position: absolute;
    max-width: none;
    object-fit: cover;
  }

  /* Dark enough at the top for the name, and fading into the page's own
     colour at the bottom, so the words read in every theme. */
  .shade {
    position: absolute;
    inset: 0;
    background:
      linear-gradient(to bottom, color-mix(in srgb, var(--shadow) 45%, transparent), transparent 32%),
      linear-gradient(to top, color-mix(in srgb, var(--bg) 92%, transparent) 0%, transparent 62%);
  }

  .top {
    position: absolute;
    left: 18px;
    right: 18px;
    top: 16px;
    font-weight: 400;
    color: var(--on-photo);
  }

  .about {
    position: absolute;
    left: 18px;
    right: 18px;
    bottom: 16px;
  }

  .name {
    font-size: 17px;
    font-weight: 500;
    line-height: 1.25;
    color: var(--text-strong);
    animation: rise 520ms 380ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
  }

  .where {
    margin-top: 2px;
    font-size: 12px;
    color: var(--text-2);
    animation: rise 520ms 460ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
  }

  .since {
    margin-top: 6px;
    font-size: 11px;
    color: var(--muted);
    animation: rise 520ms 540ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
  }

  .progress {
    position: absolute;
    left: 0;
    bottom: 0;
    height: 2px;
    width: 100%;
    background: var(--accent);
    transform-origin: left;
    animation: run linear both;
    opacity: 0.8;
  }

  .none {
    font-size: 13px;
    color: var(--faint);
  }

  @keyframes cell {
    to {
      opacity: 1;
    }
  }

  @keyframes drift {
    from {
      transform: scale(1);
    }
    to {
      transform: scale(1.07);
    }
  }

  @keyframes run {
    from {
      transform: scaleX(0);
    }
  }

  @keyframes rise {
    from {
      opacity: 0;
      transform: translateY(6px);
    }
  }
</style>
