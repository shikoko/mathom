<script lang="ts">
  import { paths } from "../router.svelte";
</script>

<div class="screen">
  <div class="soon card">
    <span class="mono label">COMING NEXT</span>
    <h1>Renewals</h1>
    <p>
      Insurance, passports, subscriptions and warranties, with reminders before they run out. Warranty dates you add to
      items already show up on <a href={paths.home()}>Home</a> under “Ending soon”.
    </p>
  </div>
</div>

<style>
  .screen {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
  }

  .soon {
    max-width: 460px;
    padding: 28px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .label {
    font-size: 11px;
    letter-spacing: 0.06em;
    color: var(--accent);
  }

  h1 {
    font-size: 26px;
    font-weight: 600;
    letter-spacing: -0.02em;
  }

  p {
    color: var(--muted);
    line-height: 1.55;
  }

  a {
    color: var(--text);
    text-decoration: underline;
    text-underline-offset: 3px;
  }
</style>
