<script lang="ts">
  // A scanned photo with a bracket round every thing the assistant found,
  // numbered like the list beside it. While it's looking, a dotted line
  // sweeps down the photo.
  import { api, type Scan } from "../api";
  import Corners from "../components/Corners.svelte";

  interface Props {
    scan: Scan;
    selected?: string | null;
    hovered?: string | null;
    /** Whether each suggestion is ticked to be added. */
    ticked: (id: string) => boolean;
    onselect?: (id: string) => void;
    onhover?: (id: string | null) => void;
  }

  let { scan, selected = null, hovered = null, ticked, onselect, onhover }: Props = $props();

  /** Unsure ones show a question mark and the check colour. */
  const check = (sure: number) => sure === 1;

  /** A receipt's lines sit close together, so their numbers go beside them. */
  const lines = $derived(scan.kind === "receipt");
</script>

<div class="photo" style:aspect-ratio="{scan.width} / {scan.height}">
  <img src={api.fileUrl(scan.photo)} alt={scan.title ?? scan.fileName} />
  {#if scan.state === "scanning"}
    <div class="sweep" aria-hidden="true"><i class="veil"></i><i class="line"></i></div>
  {:else if scan.state === "failed"}
    <div class="dim" aria-hidden="true"></div>
  {/if}
  {#if scan.state === "done"}
    {#each scan.suggestions as s, i (s.id)}
      {#if s.box}
        {@const lit = selected === s.id || hovered === s.id}
        <button
          class="box"
          class:lit
          class:out={!ticked(s.id)}
          style:left="{s.box.x * 100}%"
          style:top="{s.box.y * 100}%"
          style:width="{s.box.w * 100}%"
          style:height="{s.box.h * 100}%"
          style:animation-delay="{i * 45}ms"
          onclick={() => onselect?.(s.id)}
          onpointerenter={() => onhover?.(s.id)}
          onpointerleave={() => onhover?.(null)}
          aria-label={s.name}
        >
          <Corners
            arm={lines ? 7 : 11}
            tone={lit ? "var(--accent)" : check(s.sure) ? "var(--notice)" : "var(--on-photo)"}
          />
          <span
            class="n mono"
            class:check={check(s.sure)}
            class:below={!lines && s.box.y < 0.05}
            class:beside={lines && s.box.x > 0.06}
          >
            {check(s.sure) ? "?" : String(i + 1).padStart(2, "0")}
          </span>
        </button>
      {/if}
    {/each}
  {/if}
</div>

<style>
  .photo {
    position: relative;
    overflow: hidden;
    border-radius: var(--radius-l);
    background: var(--surface-2);
  }

  img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .box {
    position: absolute;
    padding: 0;
    border: 0;
    background: transparent;
    animation: pop 260ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
  }

  .box:hover,
  .box.lit {
    background: color-mix(in srgb, var(--accent) 12%, transparent);
  }

  .box.out:not(.lit) {
    opacity: 0.45;
  }

  .n {
    position: absolute;
    left: 0;
    top: -22px;
    padding: 1px 5px;
    border-radius: 3px;
    background: color-mix(in srgb, var(--bg) 80%, transparent);
    color: var(--text-strong);
    font-size: 11px;
    line-height: 16px;
  }

  .n.below {
    top: 4px;
    left: 4px;
  }

  .n.beside {
    top: 50%;
    left: auto;
    right: 100%;
    margin-right: 6px;
    transform: translateY(-50%);
  }

  .n.check {
    color: var(--notice);
  }

  .lit .n {
    background: var(--accent);
    color: var(--accent-ink);
  }

  /* Looking: a dotted line sweeps down and the photo darkens below it. */
  .sweep {
    position: absolute;
    inset: 0;
  }

  .veil,
  .line {
    position: absolute;
    left: 0;
    right: 0;
    animation: sweep 2.6s cubic-bezier(0.45, 0, 0.55, 1) infinite;
  }

  .veil {
    bottom: 0;
    background: color-mix(in srgb, var(--bg) 50%, transparent);
  }

  .line {
    height: 3px;
    margin-top: -2px;
    background: repeating-linear-gradient(90deg, var(--accent) 0 3px, transparent 3px 5px);
    box-shadow: 0 0 18px var(--accent);
  }

  @keyframes sweep {
    from {
      top: 0%;
    }
    to {
      top: 100%;
    }
  }

  .dim {
    position: absolute;
    inset: 0;
    background: color-mix(in srgb, var(--bg) 60%, transparent);
  }

  @keyframes pop {
    from {
      opacity: 0;
      transform: scale(1.12);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .box {
      animation: none;
    }

    .veil,
    .line {
      animation-duration: 6s;
    }
  }
</style>
