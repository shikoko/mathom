<script lang="ts">
  // A question typed in the find box, answered: the answer in LED cells when
  // it's short, a sentence, the words on the page it comes from, and which
  // paper and page, open beside it with those words lit. Before it's asked,
  // a line on pressing Enter and what's sent; while it's asked, a line that
  // says so. The assistant answers from the papers alone.
  import { anyModelName, provider } from "../assistant/catalogue";
  import { assistant } from "../assistant/assistant.svelte";
  import Icon from "../components/Icon.svelte";
  import { paths } from "../router.svelte";
  import LedText from "./LedText.svelte";
  import { ledable } from "./led";
  import { answerLook, isQuestion, keptIn } from "./model";
  import { papers } from "./state.svelte";

  const question = $derived(papers.query.trim());
  const answer = $derived(papers.answer?.question === question ? papers.answer.result : null);
  const source = $derived(answer?.paperId ? papers.byId(answer.paperId) : null);
  const settings = $derived(assistant.settings);
  const here = $derived(settings?.provider === "ollama");
  const maker = $derived(settings?.provider ? provider(settings.provider).maker : "");

  function showSource() {
    if (!answer?.paperId) return;
    papers.showAt(answerLook(answer));
  }
</script>

{#if papers.asking}
  <p class="line reading mono" aria-live="polite">READING YOUR PAPERS<span class="dots"><i>.</i><i>.</i><i>.</i></span></p>
{:else if answer}
  <section class="answer" aria-label="Answer">
    <div class="readout">
      <span class="label">{papers.answer?.question}</span>
      {#if answer.found && answer.short}
        {#if ledable(answer.short)}
          <LedText text={answer.short} cell={answer.short.length > 9 ? 5 : 7} />
        {:else}
          <p class="short mono">{answer.short}</p>
        {/if}
      {/if}
      <p class="said" class:missing={!answer.found}>{answer.said}</p>
      {#if answer.quote}<blockquote>“{answer.quote}”</blockquote>{/if}
      {#if source}
        <p class="from">
          <button class="link plain" onclick={showSource}><Icon name="file" size={13} />{source.title}{answer.page ? `, page ${answer.page}` : ""}</button>
          {#if keptIn(source.placePath)}<span class="faint">Original in {keptIn(source.placePath)}</span>{/if}
        </p>
      {/if}
      <p class="sent mono">
        ASKED {anyModelName(answer.model).toUpperCase()} · {answer.pages ? `${answer.pages} ${answer.pages === 1 ? "PAGE" : "PAGES"} READ` : "DETAILS ONLY"} ·
        {(answer.millis / 1000).toFixed(1)} S
      </p>
    </div>
    <button class="btn icon close" aria-label="Clear the question" title="Clear" onclick={() => papers.find("")}><Icon name="close" size={14} /></button>
  </section>
{:else if isQuestion(question)}
  <p class="line">
    {#if settings?.on}
      <span class="key mono">↵</span>
      <span>
        Press Enter to ask the assistant.
        <span class="faint">
          {here
            ? "It answers on this computer, only from what your papers say."
            : `${maker} is sent your papers' details and the pages with these words, and answers only from those.`}
        </span>
      </span>
    {:else}
      <span class="faint">
        Turn on the assistant to ask your papers questions: <a class="link" href={paths.settings("assistant")}>Settings › AI assistant</a>
      </span>
    {/if}
  </p>
{/if}

<style>
  .line {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 0;
    font-size: 13px;
  }

  .key {
    padding: 2px 7px;
    border-radius: var(--radius-s);
    background: var(--surface-3);
    color: var(--muted);
    font-size: 12px;
  }

  .reading {
    font-size: 11.5px;
    letter-spacing: var(--caps);
    color: var(--accent);
  }

  .dots i {
    font-style: normal;
    animation: blink 1s infinite;
  }

  .dots i:nth-child(2) {
    animation-delay: 0.2s;
  }

  .dots i:nth-child(3) {
    animation-delay: 0.4s;
  }

  @keyframes blink {
    50% {
      opacity: 0.2;
    }
  }

  .answer {
    display: flex;
    align-items: flex-start;
    gap: 12px;
    padding: 20px 22px;
    border-radius: var(--radius-l);
    background: var(--surface-1);
    animation: rise 300ms cubic-bezier(0.3, 0.7, 0.2, 1);
  }

  @keyframes rise {
    from {
      opacity: 0;
      transform: translateY(8px);
    }
  }

  .readout {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 12px;
  }

  .short {
    margin: 0;
    font-size: 24px;
    color: var(--accent);
  }

  .said {
    max-width: 70ch;
    margin: 0;
    font-size: 16px;
    line-height: 1.5;
    color: var(--text-strong);
  }

  .said.missing {
    color: var(--text-2);
  }

  blockquote {
    max-width: 70ch;
    margin: 0;
    padding-left: 12px;
    border-left: 2px solid var(--accent);
    font-size: 13.5px;
    line-height: 1.5;
    color: var(--muted);
  }

  .from {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 12px;
    margin: 0;
    font-size: 13px;
  }

  .link {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--accent);
    font: inherit;
  }

  .plain {
    padding: 0;
    border: 0;
    background: transparent;
  }

  .sent {
    margin: 0;
    font-size: 10.5px;
    letter-spacing: var(--caps);
    color: var(--faint);
  }

  .close {
    flex: none;
    width: 30px;
    height: 30px;
  }
</style>
