<script lang="ts">
  // Changes: the second switch under AI apps. Off, apps only read; on, they
  // can add things, move them, fix their details and add renewals when you
  // ask, but never delete, and never reach the vault or the house plan.
  import { api, type AiApps } from "../api";
  import { app } from "../app.svelte";
  import { paths } from "../router.svelte";

  let { apps, onapps }: { apps: AiApps; onapps: (apps: AiApps) => void } = $props();
  let busy = $state(false);

  async function turn(on: boolean) {
    busy = true;
    try {
      onapps(await api.setAiChanges(on));
    } catch (error) {
      app.fail(error);
    } finally {
      busy = false;
    }
  }
</script>

<div class="section-head changes-head">
  <h3 id="ai-changes" class="label">Changes</h3>
  <label class="head-switch">
    <span>{apps.changes ? "On" : "Off"}</span>
    <input
      type="checkbox"
      role="switch"
      class="switch"
      aria-labelledby="ai-changes"
      checked={apps.changes}
      disabled={busy}
      onchange={(e) => void turn(e.currentTarget.checked)}
    />
  </label>
</div>
<p class="lead">
  Let them add things, move them, fix details and add renewals when you ask, like “I moved the projector to the
  bedroom”. Each change says which app made it and why, and you can undo it in
  <a href={paths.activity()}>Activity</a> for 30 days.
</p>

{#if apps.changes}
  <div class="card rows">
    <div class="row">
      <span class="text">
        <span>Add things and renewals</span>
        <span class="hint">With a place, price, dates, tags and notes. Photos and files you add in MATHOM.</span>
      </span>
      <span class="always mono yes">YES</span>
    </div>
    <div class="row">
      <span class="text">
        <span>Move things, and fix their details</span>
        <span class="hint">Like where something is, a warranty date or a serial number.</span>
      </span>
      <span class="always mono yes">YES</span>
    </div>
    <div class="row">
      <span class="text">
        <span>Delete anything</span>
        <span class="hint">They can’t remove things, places or renewals. You do that in MATHOM.</span>
      </span>
      <span class="always mono">NEVER</span>
    </div>
    <div class="row">
      <span class="text">
        <span>The vault, and your house plan</span>
        <span class="hint">They can’t see the vault, or change rooms, furniture or the plan.</span>
      </span>
      <span class="always mono">NEVER</span>
    </div>
  </div>
{/if}

<style>
  .changes-head {
    margin-top: 28px;
  }

  .head-switch {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 13px;
    color: var(--muted);
    cursor: pointer;
  }

  .always {
    flex: none;
    font-size: 10.5px;
    letter-spacing: var(--caps);
    color: var(--faint);
  }

  .yes {
    color: var(--ok);
  }

  .lead a {
    color: var(--accent);
  }
</style>
