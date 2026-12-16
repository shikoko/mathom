// Papers as the screens share them: the list from the core, the words looked
// for and what was found, which paper is open and on which page, and the
// things you do to one. The list loads when Papers first shows, and again
// after every change anywhere. A PDF's words are read once, after it's
// added (or the first time it's seen unread), and sent to the core so they
// can be found. The assistant reads a paper when asked, and answers
// questions typed in the find box.

import {
  api,
  type PagePicture,
  type Paper,
  type PaperAnswer,
  type PaperFact,
  type PaperFile,
  type PaperFound,
  type PaperInput,
  type PaperKind,
  type PhotoBox,
  type PickedFile,
} from "../api";
import { app } from "../app.svelte";
import { answerLook, filledText, findWords, isPdf, nameGuessed, pageIndex, unread } from "./model";
import { pagePicture, readPages } from "./pdf";

/** How long typing rests before the words are looked for. */
const FIND_AFTER_MS = 120;

/** The most scanned pages drawn for the assistant, as the core sends at most (see `MOST_PICTURES`). */
const MOST_PICTURES = 8;

/** Where to look on a paper's page: words to light, a run of them like a quote, or a spot on a photo. */
export interface Look {
  paperId: string;
  fileId: string | null;
  page: number | null;
  find: string;
  phrase?: string;
  spot: PhotoBox | null;
}

class Papers {
  /** Null until the first load. */
  list = $state.raw<Paper[] | null>(null);
  /** The words looked for, and the papers found with them; null while there are none. */
  query = $state("");
  found = $state.raw<PaperFound[] | null>(null);
  kind = $state<PaperKind | null>(null);
  /** The paper open beside the list, and its page, from 0 across its files. */
  open = $state<string | null>(null);
  page = $state(0);
  /** A paper just added or changed, lit in the list for a moment. */
  lit = $state<string | null>(null);
  /** The add form, with the files picked for it, or the edit form for one. */
  form = $state<{ editing: Paper | null; files: PickedFile[]; itemId?: string | null } | null>(null);
  /** The paper files are being picked for or copied into. */
  adding = $state<string | null>(null);
  /** The paper the assistant is reading. */
  assisting = $state<string | null>(null);
  /** A fact or an answer to show on its page. */
  look = $state.raw<Look | null>(null);
  /** The question being answered, then the answer. */
  asking = $state<string | null>(null);
  answer = $state.raw<{ question: string; result: PaperAnswer } | null>(null);
  private reads = new Map<string, Promise<void>>();
  private started = false;
  private findTimer: ReturnType<typeof setTimeout> | undefined;
  private asked = 0;

  byId(id: string | null): Paper | null {
    return this.list?.find((p) => p.id === id) ?? null;
  }

  forItem(itemId: string): Paper[] {
    return (this.list ?? []).filter((p) => p.itemId === itemId);
  }

  start() {
    if (this.started) return;
    this.started = true;
    $effect.root(() => {
      $effect(() => {
        void app.version;
        void this.load();
      });
    });
  }

  async load() {
    try {
      this.list = await api.papers();
      if (this.query.trim()) this.find(this.query, 0);
      void this.readAll();
    } catch (error) {
      app.fail(error);
    }
  }

  /** Looks for words, after typing rests. In a question, the words every question has are left out. */
  find(query: string, wait = FIND_AFTER_MS) {
    this.query = query;
    clearTimeout(this.findTimer);
    const ask = ++this.asked;
    const wanted = findWords(query);
    if (!wanted.trim()) {
      this.found = null;
      return;
    }
    this.findTimer = setTimeout(async () => {
      try {
        const found = await api.findInPapers(wanted);
        if (ask === this.asked) this.found = found;
      } catch (error) {
        app.fail(error);
      }
    }, wait);
  }

  /** Opens a paper beside the list, on a found page when one's given. */
  show(id: string | null, fileId: string | null = null, page: number | null = null) {
    this.open = id;
    this.look = null;
    const paper = this.byId(id);
    this.page = paper ? pageIndex(paper, fileId, page) : 0;
  }

  /** Opens a paper on a page and points at something there. */
  showAt(look: Look) {
    this.show(look.paperId, look.fileId, look.page);
    this.look = look;
  }

  /** Shows a fact on its page: its words lit, or where it is on a photo. */
  showFact(paper: Paper, fact: PaperFact) {
    this.showAt({ paperId: paper.id, fileId: fact.fileId, page: fact.page, find: fact.spot ? "" : fact.value, spot: fact.spot });
  }

  private replace(paper: Paper) {
    this.list = (this.list ?? []).map((p) => (p.id === paper.id ? paper : p));
  }

  /** Reads the words off every PDF that hasn't been read, one at a time. */
  private async readAll() {
    for (const paper of this.list ?? []) {
      for (const file of unread(paper)) await this.read(paper, file);
    }
  }

  /** Reads a PDF's words once; asked again, it's the same reading. */
  private read(paper: Paper, file: PaperFile): Promise<void> {
    const known = this.reads.get(file.id);
    if (known) return known;
    const reading = (async () => {
      try {
        const pages = await readPages(api.fileUrl(file.path));
        this.replace(await api.setPaperPages(paper.id, file.id, pages));
        if (this.query.trim()) this.find(this.query, 0);
      } catch {
        // A PDF pdf.js can't open stays unread; it still opens in the system's app.
      }
    })();
    this.reads.set(file.id, reading);
    return reading;
  }

  /** The pages of its PDFs that are scans, with no words of their own, drawn for the assistant. */
  private async scannedPages(paper: Paper): Promise<PagePicture[]> {
    const pictures: PagePicture[] = [];
    for (const file of paper.files.filter(isPdf)) {
      const url = api.fileUrl(file.path);
      const pages = await readPages(url).catch(() => [] as string[]);
      for (const [i, text] of pages.entries()) {
        if (pictures.length >= MOST_PICTURES) return pictures;
        if (!text.trim()) pictures.push({ fileId: file.id, page: i + 1, ...(await pagePicture(url, i + 1)) });
      }
    }
    return pictures;
  }

  /**
   * Has the assistant read a paper: its PDFs' own words go as words, its
   * photos and scanned pages as pictures. What it fills in is said after.
   */
  async readWith(paper: Paper, retitle = nameGuessed(paper)) {
    if (this.assisting) return;
    this.assisting = paper.id;
    try {
      for (const file of unread(paper)) await this.read(paper, file);
      const pictures = await this.scannedPages(paper);
      const { paper: read, filled } = await api.readPaper(paper.id, pictures, retitle);
      this.replace(read);
      this.changed(read.id);
      app.toast(filledText(read.title, filled));
    } catch (error) {
      app.fail(error);
    } finally {
      this.assisting = null;
    }
  }

  /** Asks the assistant a question, and opens the paper the answer is from on its page. */
  async ask(question: string) {
    const q = question.trim();
    if (!q || this.asking) return;
    this.asking = q;
    this.answer = null;
    this.look = null;
    try {
      const result = await api.askPapers(q);
      this.answer = { question: q, result };
      if (result.paperId) this.showAt(answerLook(result));
    } catch (error) {
      app.fail(error);
    } finally {
      this.asking = null;
    }
  }

  /** After a change: every screen that shows papers or renewals loads again. */
  private changed(id: string | null = null) {
    this.lit = id;
    if (id) setTimeout(() => this.lit === id && (this.lit = null), 2600);
    app.changed();
  }

  /** Asks for a paper's files, then opens the add form with them. */
  async pickAndAdd(itemId: string | null = null) {
    try {
      const files = await api.pickFiles("file");
      if (files.length) this.form = { editing: null, files, itemId };
    } catch (error) {
      app.fail(error);
    }
  }

  async save(input: PaperInput, id: string | null, files: PickedFile[] = []): Promise<Paper> {
    const saved = id ? await api.updatePaper(id, input) : await api.createPaper(input, files);
    this.changed(saved.id);
    return saved;
  }

  async addFiles(paper: Paper) {
    if (this.adding) return;
    this.adding = paper.id;
    try {
      const picked = await api.pickFiles("file");
      if (picked.length) {
        await api.addPaperFiles(paper.id, picked);
        this.changed();
      }
    } catch (error) {
      app.fail(error);
    } finally {
      this.adding = null;
    }
  }

  async removeFile(paper: Paper, file: PaperFile) {
    try {
      await api.removePaperFile(paper.id, file.id);
      this.page = 0;
      this.changed();
    } catch (error) {
      app.fail(error);
    }
  }

  async openFile(paper: Paper, file: PaperFile) {
    try {
      await api.openPaperFile(paper.id, file.id);
    } catch (error) {
      app.fail(error);
    }
  }

  async showFile(paper: Paper, file: PaperFile) {
    try {
      await api.showPaperFile(paper.id, file.id);
    } catch (error) {
      app.fail(error);
    }
  }

  async remind(paper: Paper) {
    try {
      const saved = await api.remindPaper(paper.id);
      this.changed(saved.id);
      app.toast(`${saved.title} is in Renewals.`);
    } catch (error) {
      app.fail(error);
    }
  }

  async remove(paper: Paper) {
    try {
      await api.deletePaper(paper.id);
      if (this.open === paper.id) this.open = null;
      this.changed();
      app.toast(`Deleted ${paper.title}.`);
    } catch (error) {
      app.fail(error);
    }
  }
}

export const papers = new Papers();
