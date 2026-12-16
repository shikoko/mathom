// Papers in the browser preview: the stand-ins (paperStandIns.ts) kept in
// memory as the core keeps papers (crates/core/src/papers), with the words
// the Papers screen reads off their pages, and a find that works like the
// core's: every word must start a word somewhere in the paper. The
// assistant reads them and answers questions as paperAssistant.ts says.

import type { Api, AssistantSettings, Lit, Paper, PaperFact, PaperFile, PaperFound, PaperHit, PaperInput, PickedFile } from "../types";
import { words } from "../../search-words";
import { isoDate, newId, now, type Library } from "./library";
import { cannedAnswer, readingOf } from "./paperAssistant";
export { startingAssistant } from "./paperAssistant";
import { pdfOf, STAND_INS } from "./paperStandIns";
import receiptPhoto from "./receipt.jpg";

type PaperCalls = Pick<
  Api,
  | "papers"
  | "createPaper"
  | "updatePaper"
  | "deletePaper"
  | "addPaperFiles"
  | "removePaperFile"
  | "setPaperPages"
  | "findInPapers"
  | "remindPaper"
  | "openPaperFile"
  | "showPaperFile"
  | "readPaper"
  | "askPapers"
>;

/** What the preview keeps: a paper as the form sends it, its files, and the words on their pages. */
interface Row extends PaperInput {
  id: string;
  files: PaperFile[];
  pages: Map<string, string[]>;
  summary: string | null;
  facts: PaperFact[];
  readWith: string | null;
  readAt: string | null;
  createdAt: string;
  updatedAt: string;
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const unread = { summary: null, facts: [], readWith: null, readAt: null };

const day = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return isoDate(d);
};

const fileOf = (fileName: string, path: string, mime: string | null, size: number): PaperFile => ({
  id: newId(),
  fileName,
  path,
  mime,
  size,
  pages: mime?.startsWith("image/") ? 1 : null,
  readBy: null,
});

/** A few words either side of the first word found in `text`, the found ones lit. */
function snippet(text: string, terms: string[], around = 7): Lit[] | null {
  const runs = text.split(/(\s+)/);
  const hit = (w: string) => {
    const [folded] = words(w);
    return !!folded && terms.some((t) => folded.startsWith(t));
  };
  const first = runs.findIndex(hit);
  if (first < 0) return null;
  const from = Math.max(0, first - around * 2);
  const to = Math.min(runs.length, first + around * 2 + 1);
  const out: Lit[] = from > 0 ? [{ text: "…", lit: false }] : [];
  for (const run of runs.slice(from, to)) {
    const lit = hit(run);
    const last = out[out.length - 1];
    if (last && last.lit === lit && !lit) last.text += run;
    else out.push({ text: run, lit });
  }
  if (to < runs.length) out.push({ text: "…", lit: false });
  return out;
}

export function papersIn(
  lib: Library,
  renewals: Pick<Api, "renewals" | "createRenewal">,
  assistant: () => AssistantSettings,
): PaperCalls {
  let rows: Row[] | null = null;

  const placeAt = (path: string) => {
    let parent: string | null = lib.places[0]?.id ?? null;
    for (const name of path.split("/")) {
      parent = lib.children(parent).find((p) => p.name === name)?.id ?? null;
      if (!parent) return null;
    }
    return parent;
  };

  async function own(): Promise<Row[]> {
    if (rows) return rows;
    // A fresh library, like `?empty`, has no papers yet.
    if (!lib.items.length) return (rows = []);
    const listed = await renewals.renewals();
    rows = STAND_INS.map((s, n) => {
      const pdf = pdfOf(s);
      const file = pdf
        ? fileOf(s.fileName, URL.createObjectURL(pdf), "application/pdf", pdf.size)
        : fileOf(s.fileName, receiptPhoto, "image/jpeg", 40_000);
      const created = new Date(Date.now() - (n + 1) * 86_400_000 * 3).toISOString();
      return {
        id: newId(),
        title: s.title,
        kind: s.kind,
        forWhom: s.forWhom ?? null,
        issuer: s.issuer ?? null,
        number: s.number ?? null,
        dated: s.dated == null ? null : day(s.dated),
        ends: s.ends == null ? null : day(s.ends),
        placeId: s.kept ? placeAt(s.kept) : null,
        keptNote: s.keptNote ?? null,
        itemId: s.item ? (lib.items.find((i) => i.name === s.item)?.id ?? null) : null,
        renewalId: s.renewal ? (listed.find((r) => r.name === s.renewal && !r.fromItem)?.id ?? null) : null,
        note: null,
        files: [file],
        pages: new Map(),
        ...unread,
        createdAt: created,
        updatedAt: created,
      };
    });
    return rows;
  }

  async function shown(row: Row): Promise<Paper> {
    const renewal = row.renewalId ? (await renewals.renewals()).find((r) => r.id === row.renewalId) : undefined;
    const { pages: _, ...paper } = row;
    return {
      ...paper,
      files: row.files.map((f) => ({ ...f })),
      placePath: lib.path(row.placeId),
      itemName: lib.items.find((i) => i.id === row.itemId)?.name ?? null,
      renewalId: renewal?.id ?? null,
      renewalName: renewal?.name ?? null,
    };
  }

  async function rowOf(id: string): Promise<Row> {
    const row = (await own()).find((r) => r.id === id);
    if (!row) throw "That paper doesn't exist any more.";
    return row;
  }

  const checked = (input: PaperInput): PaperInput => {
    const title = input.title.trim();
    if (!title) throw "Give it a name, like Passport.";
    for (const date of [input.dated, input.ends]) {
      if (date?.trim() && !/^\d{4}-\d{2}-\d{2}$/.test(date.trim())) throw "The date should look like 2027-02-12.";
    }
    if (input.placeId) lib.row(input.placeId);
    const blank = (v: string | null) => v?.trim() || null;
    return {
      ...input,
      title,
      forWhom: blank(input.forWhom),
      issuer: blank(input.issuer),
      number: blank(input.number),
      dated: blank(input.dated),
      ends: blank(input.ends),
      keptNote: blank(input.keptNote),
      note: blank(input.note),
    };
  };

  const filesFrom = (files: PickedFile[]) =>
    files.map((f) => fileOf(f.name, f.path, /\.pdf$/i.test(f.name) ? "application/pdf" : /\.(jpe?g|png|webp|heic)$/i.test(f.name) ? "image/jpeg" : null, 0));

  return {
    async papers() {
      const list = await Promise.all((await own()).map(shown));
      return list.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" }));
    },

    async createPaper(input, files) {
      const at = now();
      const row: Row = { ...checked(input), id: newId(), files: filesFrom(files), pages: new Map(), ...unread, createdAt: at, updatedAt: at };
      (await own()).push(row);
      return shown(row);
    },

    async updatePaper(id, input) {
      const row = await rowOf(id);
      Object.assign(row, checked(input), { updatedAt: now() });
      return shown(row);
    },

    async deletePaper(id) {
      await rowOf(id);
      rows = (await own()).filter((r) => r.id !== id);
    },

    async addPaperFiles(id, files) {
      const row = await rowOf(id);
      row.files.push(...filesFrom(files));
      return shown(row);
    },

    async removePaperFile(id, fileId) {
      const row = await rowOf(id);
      row.files = row.files.filter((f) => f.id !== fileId);
      row.pages.delete(fileId);
      return shown(row);
    },

    async setPaperPages(id, fileId, pages) {
      const row = await rowOf(id);
      const file = row.files.find((f) => f.id === fileId);
      if (!file) throw "That file isn't with this paper.";
      row.pages.set(fileId, pages.map((p) => p.replace(/\s+/g, " ").trim()));
      Object.assign(file, { pages: pages.length, readBy: "pdf" });
      return shown(row);
    },

    async findInPapers(query) {
      const terms = words(query);
      if (!terms.length) return [];
      const has = (text: string) => (t: string) => words(text).some((w) => w.startsWith(t));
      const found: { score: number; found: PaperFound }[] = [];
      for (const row of await own()) {
        const facts = row.facts.map((f) => `${f.label} ${f.value}`);
        const details = [row.forWhom, row.issuer, row.number, row.keptNote, row.note, row.kind, row.summary, ...facts].filter(Boolean).join(" ");
        const pages = row.files.flatMap((f) => (row.pages.get(f.id) ?? []).map((text, i) => ({ f, page: i + 1, text })));
        const all = [row.title, details, ...pages.map((p) => p.text)].join(" ");
        if (!terms.every(has(all))) continue;
        const hits: PaperHit[] = [];
        const inDetails = snippet(details, terms);
        if (inDetails) hits.push({ fileId: null, page: null, words: inDetails });
        for (const p of pages) {
          const words = snippet(p.text, terms);
          if (words) hits.push({ fileId: p.f.id, page: p.page, words });
        }
        const score = (terms.some(has(row.title)) ? 10 : 0) + (inDetails ? 3 : 0) + hits.length;
        const onPages = hits.filter((h) => h.page != null).length;
        const shownHits = hits.slice(0, 3);
        const morePages = onPages - shownHits.filter((h) => h.page != null).length;
        found.push({ score, found: { paperId: row.id, hits: shownHits, morePages } });
      }
      return found.sort((a, b) => b.score - a.score).map((f) => f.found);
    },

    async remindPaper(id) {
      const row = await rowOf(id);
      if (row.renewalId) return shown(row);
      if (!row.ends) throw "Say when it ends first.";
      const kind = { identity: "documents", insurance: "insurance", car: "car", home: "home" } as const;
      const renewal = await renewals.createRenewal({
        name: row.title,
        kind: kind[row.kind as keyof typeof kind] ?? "documents",
        date: row.ends,
        verb: "ends",
        every: null,
        remindDays: row.kind === "identity" ? 90 : 30,
        placeId: row.placeId,
        itemId: row.itemId,
        note: null,
      });
      row.renewalId = renewal.id;
      return shown(row);
    },

    async openPaperFile(id, fileId) {
      const file = (await rowOf(id)).files.find((f) => f.id === fileId);
      if (file) window.open(file.path, "_blank");
    },

    async showPaperFile() {},

    async readPaper(id, _pictures, retitle) {
      const settings = assistant();
      if (!settings.on) throw "Turn the assistant on in Settings first.";
      const row = await rowOf(id);
      const file = row.files[0];
      if (!file) throw "There's nothing on this paper to read yet: add its PDF or a photo of each page.";
      await pause(1800);
      const read = readingOf(row.title, row.pages.get(file.id)?.[0] ?? "");
      const filled: string[] = [];
      if (retitle && read.title && read.title !== row.title) (row.title = read.title), filled.push("title");
      if (row.kind === "other" && read.kind && read.kind !== "other") (row.kind = read.kind), filled.push("kind");
      if (!row.dated && read.dated) (row.dated = read.dated), filled.push("dated");
      row.summary = read.summary;
      row.facts = read.facts.map((f) => ({ label: f.label, value: f.value, fileId: file.id, page: f.page, spot: f.spot ?? null }));
      if (read.photoWords && file.mime?.startsWith("image/")) {
        row.pages.set(file.id, [read.photoWords]);
        Object.assign(file, { pages: 1, readBy: "assistant" });
      }
      Object.assign(row, { readWith: settings.model, readAt: now(), updatedAt: now() });
      return { paper: await shown(row), filled };
    },

    async askPapers(question) {
      const settings = assistant();
      if (!settings.on) throw "Turn the assistant on in Settings first.";
      if (!question.trim()) throw "Ask something, like when your passport ends.";
      const list = await own();
      if (!list.length) throw "Add a paper first, then ask about it.";
      await pause(1400);
      const canned = cannedAnswer(question);
      const row = canned && list.find((r) => r.title === canned.title);
      const sent = { pages: canned ? 3 : 0, model: settings.model ?? "", millis: 1400 };
      if (!canned || !row) {
        const said = "Your papers don't say. Try asking with words that would be on the page.";
        return { found: false, short: "", said, quote: "", paperId: null, fileId: null, page: null, ...sent };
      }
      const { title: _, page, ...answer } = canned;
      return { found: true, ...answer, paperId: row.id, fileId: row.files[0]?.id ?? null, page, ...sent };
    },
  };
}
