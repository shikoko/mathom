<script lang="ts">
  // The ways into a locked vault: Windows Hello when it's set up, the
  // passphrase, or the recovery key when the passphrase is lost.
  import { errorMessage } from "../api";
  import Icon from "../components/Icon.svelte";
  import { vault } from "./state.svelte";

  let {
    onopen,
    autofocus = true,
    card = false,
  }: { onopen?: () => void; autofocus?: boolean; card?: boolean } = $props();

  let typed = $state("");
  let recovery = $state(false);
  let error = $state("");
  let input = $state<HTMLInputElement>();

  $effect(() => {
    void recovery;
    if (autofocus && !vault.device) input?.focus();
  });

  async function open(how: { passphrase: string } | { recoveryKey: string } | "device") {
    if (vault.opening) return;
    error = "";
    try {
      await vault.unlock(how);
      typed = "";
      onopen?.();
    } catch (e) {
      error = errorMessage(e);
      input?.select();
    }
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!typed.trim()) return;
    void open(recovery ? { recoveryKey: typed } : { passphrase: typed });
  }
</script>

<div class="unlock" class:card>
  {#if vault.device && !recovery}
    <button class="btn primary device" onclick={() => open("device")} disabled={vault.opening}>
      <Icon name="unlock" size={16} stroke={2} />Open with {vault.device}
    </button>
    <div class="or mono" aria-hidden="true">or</div>
  {/if}
  <form onsubmit={submit}>
    <input
      bind:this={input}
      bind:value={typed}
      type={recovery ? "text" : "password"}
      class:mono={recovery}
      autocomplete="off"
      spellcheck="false"
      placeholder={recovery ? "Recovery key, like 7KQ2-M9XA-…" : "Passphrase"}
      aria-label={recovery ? "Recovery key" : "Passphrase"}
      aria-invalid={error ? "true" : undefined}
    />
    <button class="btn" class:primary={!vault.device || recovery} disabled={vault.opening || !typed.trim()}>
      {vault.opening ? "Opening…" : "Open"}
    </button>
  </form>
  {#if error}<p class="error" role="alert">{error}</p>{/if}
  <button class="link" onclick={() => ((recovery = !recovery), (typed = ""), (error = ""))}>
    {recovery ? "Use my passphrase" : "Forgot it? Use your recovery key"}
  </button>
</div>

<style>
  .unlock {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
    width: 100%;
    max-width: 380px;
  }

  .device {
    height: 44px;
  }

  .or {
    align-self: center;
    font-size: 11px;
    letter-spacing: var(--caps);
    text-transform: uppercase;
    color: var(--faint);
  }

  form {
    display: flex;
    gap: 8px;
  }

  input {
    flex: 1;
    min-width: 0;
    height: 40px;
    padding: 0 12px;
    border: 0;
    border-radius: var(--radius);
    background: var(--surface-2);
    color: var(--text);
    font-size: 14px;
    outline: none;
  }

  input:focus {
    background: var(--surface-3);
  }

  input.mono {
    font-size: 13px;
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  input::placeholder {
    color: var(--faint);
    text-transform: none;
    letter-spacing: normal;
  }

  form .btn {
    height: 40px;
  }

  .error {
    font-size: 13px;
    color: var(--danger);
  }

  .link {
    align-self: center;
    border: 0;
    background: none;
    color: var(--muted);
    font-size: 13px;
    text-decoration: underline;
    text-underline-offset: 3px;
  }

  .link:hover {
    color: var(--text);
  }

  /* On a card, as in Settings: fields a shade up from it, lined up on the left. */
  .card input {
    background: var(--surface-3);
  }

  .card input:focus {
    background: var(--surface-4);
  }

  .card .or,
  .card .link {
    align-self: flex-start;
  }
</style>
