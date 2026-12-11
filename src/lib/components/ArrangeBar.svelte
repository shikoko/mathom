<script lang="ts">
  // The bar under Home's board while arranging: what dragging does, or how
  // the others make way for a widget coming in, and Reset, Add widget, Done.
  import { board, sayWay } from "../board.svelte";
  import { keyName } from "../platform";
  import { WIDGETS, type Way, type WidgetKind } from "../widgets";
  import Icon from "./Icon.svelte";

  interface Props {
    /** A widget being dragged in from the gallery, and how the others would make way for it there. */
    coming: WidgetKind | null;
    way: Way | null;
    /** Opens the gallery. */
    onadd: () => void;
  }

  let { coming, way, onadd }: Props = $props();
</script>

<div class="toolbar">
  {#if coming && way}
    <p class="hint now" role="status">
      <strong>{WIDGETS[coming].name}</strong> goes here. {sayWay(way, false)}
    </p>
  {:else if board.madeRoom}
    <p class="hint now" role="status">
      Made room for <strong>{WIDGETS[board.madeRoom.way.kind].name}</strong>. {sayWay(board.madeRoom.way)}
      <button class="undo" onclick={() => board.undoRoom()}>Undo</button>
    </p>
  {:else}
    <p class="hint">
      Drag widgets to move them, and their corners to resize them. They snap to the grid and can't overlap. Arrow
      keys move the focused one; with {keyName("shift")} they resize it.
    </p>
  {/if}
  <button class="btn" onclick={() => board.reset()}>Reset</button>
  <button class="btn" onclick={onadd}><Icon name="plus" />Add widget</button>
  <button class="btn primary" onclick={() => (board.arranging = false)}>Done</button>
</div>

<style>
  /* Arranging's own bar under the board: what to do, and the buttons. */
  .toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 12px;
    width: 100%;
  }

  .toolbar .btn.primary {
    height: 36px;
  }

  .hint {
    flex: 1;
    min-width: 280px;
    align-self: flex-start;
    font-size: 12px;
    color: var(--faint);
  }

  .hint.now {
    color: var(--text);
  }

  .undo {
    margin-left: 4px;
    padding: 2px 6px;
    border: 0;
    border-radius: var(--radius-s);
    background: transparent;
    color: var(--accent);
    font: inherit;
    font-weight: 500;
    cursor: pointer;
  }

  .undo:hover {
    background: var(--surface-3);
  }
</style>
