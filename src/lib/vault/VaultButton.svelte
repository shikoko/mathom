<script lang="ts">
  // The vault's way in, in the top bar. Open, it lights up and counts down
  // to locking itself.
  import Icon from "../components/Icon.svelte";
  import { paths, router } from "../router.svelte";
  import { clock, insideVault, vault } from "./state.svelte";
</script>

<a
  class="btn vault"
  class:lit={vault.open}
  href={paths.vault()}
  aria-current={insideVault(router.current) && router.current.name !== "settings" ? "page" : undefined}
  title={vault.open ? "The vault is open. It locks when you leave it." : "Things kept out of Home, Items and search"}
>
  <Icon name={vault.open ? "unlock" : "lock"} size={16} stroke={2} />
  Vault
  {#if vault.open}<span class="mono count">{clock(vault.left)}</span>{/if}
</a>

<style>
  .vault {
    view-transition-name: vault-button;
    height: 40px;
    gap: 8px;
    background: transparent;
    color: var(--text-2);
  }

  .vault:hover,
  .vault[aria-current="page"] {
    background: var(--surface-2);
    color: var(--text-strong);
  }

  .vault.lit {
    color: var(--accent);
  }

  .count {
    min-width: 34px;
    padding: 1px 6px;
    border-radius: var(--radius-s);
    background: var(--accent-floor);
    color: var(--accent);
    font-size: 11px;
    text-align: center;
  }
</style>
