<script lang="ts" module>
  // Line icons, drawn to match the mockups (24-unit grid, round joins).
  export type IconName =
    | "home"
    | "list"
    | "search"
    | "plus"
    | "minus"
    | "back"
    | "more"
    | "close"
    | "file"
    | "photo"
    | "trash"
    | "pin"
    | "chevron"
    | "plan"
    | "expand"
    | "arrange"
    | "settings"
    | "check"
    | "lock"
    | "unlock"
    | "scan"
    | "turn"
    | "upright"
    | "bell"
    | "papers"
    | "cloud"
    | "folder"
    | "computer"
    | "sync"
    | "history"
    | "key";
</script>

<script lang="ts">
  let { name, size = 16, stroke = 1.8 }: { name: IconName; size?: number; stroke?: number } = $props();
</script>

<svg
  aria-hidden="true"
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width={stroke}
  stroke-linecap="round"
  stroke-linejoin="round"
>
  {#if name === "papers"}
    <!-- Two sheets, one behind the other. -->
    <path d="M8 6V3h9l3 3v12h-3" /><path d="M4 7h9l3 3v11H4z" /><path d="M7 13h6M7 17h4" />
  {:else if name === "bell"}
    <path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9z" /><path d="M10 20a2 2 0 0 0 4 0" />
  {:else if name === "home"}
    <path d="M12 2l9 5v10l-9 5-9-5V7z" /><path d="M3 7l9 5 9-5" /><path d="M12 12v10" />
  {:else if name === "list"}
    <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />
  {:else if name === "settings"}
    <path d="M4 7h9M19 7h1M4 17h1M11 17h9" /><circle cx="16" cy="7" r="2.5" /><circle cx="8" cy="17" r="2.5" />
  {:else if name === "search"}
    <circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" />
  {:else if name === "plus"}
    <path d="M12 5v14M5 12h14" />
  {:else if name === "minus"}
    <path d="M5 12h14" />
  {:else if name === "back"}
    <path d="M15 6l-6 6 6 6" />
  {:else if name === "chevron"}
    <path d="M9 6l6 6-6 6" />
  {:else if name === "more"}
    <circle cx="5" cy="12" r="1" fill="currentColor" /><circle cx="12" cy="12" r="1" fill="currentColor" /><circle
      cx="19"
      cy="12"
      r="1"
      fill="currentColor"
    />
  {:else if name === "close"}
    <path d="M6 6l12 12M18 6L6 18" />
  {:else if name === "file"}
    <path d="M14 3H6v18h12V7z" /><path d="M14 3v4h4" />
  {:else if name === "photo"}
    <rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="M21 16l-5-5-9 9" />
  {:else if name === "trash"}
    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
  {:else if name === "plan"}
    <path d="M4 4h16v16H4z" /><path d="M4 12h7v8M11 4v4M15 12h5" />
  {:else if name === "expand"}
    <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
  {:else if name === "arrange"}
    <rect x="3" y="4" width="7" height="7" rx="1" /><rect x="14" y="4" width="7" height="16" rx="1" /><rect
      x="3"
      y="15"
      width="7"
      height="5"
      rx="1"
    />
  {:else if name === "check"}
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  {:else if name === "pin"}
    <path d="M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11z" /><circle cx="12" cy="10" r="2" />
  {:else if name === "lock"}
    <rect x="5" y="11" width="14" height="10" rx="1.5" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /><path d="M12 15v2" />
  {:else if name === "unlock"}
    <rect x="5" y="11" width="14" height="10" rx="1.5" /><path d="M8 11V7a4 4 0 0 1 7.6-1.7" /><path d="M12 15v2" />
  {:else if name === "scan"}
    <!-- A box in a viewfinder's corners. -->
    <path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4" /><path d="M12 7.5l4 2.2v4.6l-4 2.2-4-2.2V9.7z" /><path
      d="M8 9.7l4 2.2 4-2.2M12 11.9v4.6"
    />
  {:else if name === "turn"}
    <path d="M20 12a8 8 0 1 1-2.3-5.6" /><path d="M20 4v4h-4" />
  {:else if name === "cloud"}
    <path d="M7 18h10.5a4 4 0 0 0 .6-8A6 6 0 0 0 6.3 9.6 4.3 4.3 0 0 0 7 18z" />
  {:else if name === "folder"}
    <path d="M3 6.5V19h18V8.5h-9L10 5.5H3z" />
  {:else if name === "computer"}
    <rect x="3" y="4" width="18" height="12" rx="1.5" /><path d="M8 20h8M12 16v4" />
  {:else if name === "sync"}
    <path d="M4 11a8 8 0 0 1 14-4.5L20 8" /><path d="M20 4v4h-4" /><path d="M20 13a8 8 0 0 1-14 4.5L4 16" /><path
      d="M4 20v-4h4"
    />
  {:else if name === "history"}
    <path d="M4 12a8 8 0 1 0 2.3-5.6L4 8.5" /><path d="M4 4v4.5h4.5" /><path d="M12 8v4l3 2" />
  {:else if name === "key"}
    <circle cx="8" cy="15" r="4" /><path d="M11 12l8-8M16 7l2.5 2.5M14 9l2 2" />
  {:else if name === "upright"}
    <path d="M12 20V5M7 10l5-5 5 5" /><path d="M5 20h14" />
  {/if}
</svg>

<style>
  svg {
    display: block;
    flex: none;
  }
</style>
