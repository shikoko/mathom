import { describe, expect, it } from "vitest";
import type { Crumb, Paper, PaperAnswer, PaperFile } from "../api";
import { ledable } from "./led";
import {
  answerWords,
  filledText,
  findWords,
  isQuestion,
  kindFrom,
  nameGuessed,
  pageIndex,
  pagesOf,
  spotOf,
  titleFrom,
  unread,
} from "./model";
import { phraseAt, wordsAt } from "./pdf";

const file = (id: string, fileName: string, mime: string | null, pages: number | null, read = false): PaperFile => ({
  id,
  fileName,
  path: `/library/files/papers/p/${id}`,
  mime,
  size: 1000,
  pages,
  readBy: read ? "pdf" : null,
});

const paper = (files: PaperFile[]): Paper => ({
  id: "p",
  title: "Lease",
  kind: "home",
  forWhom: null,
  issuer: null,
  number: null,
  dated: null,
  ends: null,
  placeId: null,
  placePath: [],
  keptNote: null,
  itemId: null,
  itemName: null,
  renewalId: null,
  renewalName: null,
  note: null,
  files,
  summary: null,
  facts: [],
  readWith: null,
  readAt: null,
  createdAt: "",
  updatedAt: "",
});

describe("a paper's pages", () => {
  const lease = paper([
    file("pdf", "Lease.pdf", "application/pdf", 3, true),
    file("front", "front.jpg", "image/jpeg", 1),
    file("sheet", "Costs.xlsx", null, null),
  ]);

  it("runs through every PDF page, then each photo, and skips other files", () => {
    expect(pagesOf(lease).map((p) => `${p.file.id}:${p.page}`)).toEqual(["pdf:1", "pdf:2", "pdf:3", "front:1"]);
  });

  it("counts a PDF that hasn't been read as one page", () => {
    const fresh = paper([file("pdf", "Lease.pdf", "application/pdf", null)]);
    expect(pagesOf(fresh)).toHaveLength(1);
    expect(unread(fresh).map((f) => f.id)).toEqual(["pdf"]);
    expect(unread(lease)).toEqual([]);
  });

  it("finds where a found page is among them", () => {
    expect(pageIndex(lease, "pdf", 3)).toBe(2);
    expect(pageIndex(lease, "front", 1)).toBe(3);
    expect(pageIndex(lease, null, null)).toBe(0);
    expect(pageIndex(lease, "gone", 2)).toBe(0);
  });
});

describe("first guesses from a file's name", () => {
  it("names it from the file", () => {
    expect(titleFrom("Home insurance policy 2026.pdf")).toBe("Home insurance policy 2026");
    expect(titleFrom("tenancy-agreement_signed.PDF")).toBe("Tenancy agreement signed");
    expect(titleFrom("statement 2026-11-30.pdf")).toBe("Statement 2026-11-30");
    expect(titleFrom("IMG_2041.jpg")).toBe("");
    expect(titleFrom("scan 3.pdf")).toBe("");
  });

  it("guesses its kind", () => {
    expect(kindFrom("Passport scan.pdf")).toBe("identity");
    expect(kindFrom("Policy schedule.pdf")).toBe("insurance");
    expect(kindFrom("Brava manual.pdf")).toBe("manuals");
    expect(kindFrom("invoice-4471.pdf")).toBe("receipts");
    expect(kindFrom("Tenancy agreement.pdf")).toBe("home");
    expect(kindFrom("Payslip November.pdf")).toBe("money");
    expect(kindFrom("Warranty card.pdf")).toBe("receipts");
    expect(kindFrom("Car inspection report.pdf")).toBe("car");
    expect(kindFrom("Current account.pdf")).toBeNull();
    expect(kindFrom("IMG_2041.jpg")).toBeNull();
  });
});

describe("where words sit", () => {
  it("finds words starting with what's looked for, accents folded", () => {
    expect(wordsAt("The excess is €250 for Escape", ["exc", "escape"])).toEqual([
      [4, 10],
      [23, 29],
    ]);
    expect(wordsAt("Carte d'identité", ["identite"])).toEqual([[8, 16]]);
    expect(wordsAt("Nothing here", ["excess"])).toEqual([]);
  });

  it("says where an original is on the house", () => {
    const path: Crumb[] = [
      { id: "h", name: "Home", kind: "home" },
      { id: "l", name: "Ground floor", kind: "level" },
      { id: "r", name: "Office", kind: "room" },
      { id: "f", name: "Desk", kind: "furniture" },
      { id: "c", name: "Top drawer", kind: "container" },
    ];
    expect(spotOf(path)).toEqual({ levelId: "l", roomId: "r", zoneId: null, furnitureId: "f" });
    expect(spotOf([])).toEqual({ levelId: null, roomId: null, zoneId: null, furnitureId: null });
  });
});

describe("questions for the assistant", () => {
  it("tells a question from words to find", () => {
    expect(isQuestion("What's the excess on the home insurance?")).toBe(true);
    expect(isQuestion("when does my passport end")).toBe(true);
    expect(isQuestion("excess?")).toBe(false);
    expect(isQuestion("insurance excess")).toBe(false);
    expect(isQuestion("Isle of Wight")).toBe(false);
  });

  it("finds a question's own words, and lights an answer's", () => {
    expect(findWords("What's the excess on my home insurance?")).toBe("excess home insurance");
    expect(findWords("Tenancy agreement")).toBe("Tenancy agreement");
    const answer = { quote: "", short: "€250" } as PaperAnswer;
    expect(answerWords(answer)).toBe("250");
    expect(answerWords({ ...answer, quote: "not less than two months' notice" })).toBe("not less than two months notice");
  });

  it("knows a name that was only taken from the file's", () => {
    const scanned = { ...paper([file("f", "Scan_0042.jpg", "image/jpeg", 1)]), title: "Scan_0042" };
    expect(nameGuessed(scanned)).toBe(true);
    expect(nameGuessed({ ...paper([file("f", "home-insurance.pdf", "application/pdf", 1)]), title: "Home insurance" })).toBe(true);
    expect(nameGuessed({ ...scanned, title: "Car inspection" })).toBe(false);
    expect(nameGuessed(paper([]))).toBe(false);
  });

  it("says what the assistant filled in", () => {
    expect(filledText("Passport", [])).toBe("Read Passport.");
    expect(filledText("Passport", ["number"])).toBe("Read Passport. Filled in its number.");
    expect(filledText("Lease", ["forWhom", "dated", "ends"])).toBe("Read Lease. Filled in who it's for, its date and when it ends.");
  });

  it("shows short answers in LED cells", () => {
    expect(ledable("€250")).toBe(true);
    expect(ledable("18 Feb 2027")).toBe(true);
    expect(ledable("Every 3 months")).toBe(true);
    expect(ledable("Two months' notice in writing")).toBe(false);
    expect(ledable("Größe")).toBe(false);
    expect(ledable("")).toBe(false);
  });
});

describe("lighting a quote", () => {
  it("finds a run of words across a page's pieces of text", () => {
    const pieces = ["After the first six months, the Tenant may end", "this tenancy by giving not less than two", "months' notice in writing."];
    expect(phraseAt(pieces, ["two", "months", "notice"])).toEqual([
      [1, 37, 40],
      [2, 0, 6],
      [2, 8, 14],
    ]);
    expect(phraseAt(pieces, ["three", "months"])).toEqual([]);
    expect(phraseAt(pieces, [])).toEqual([]);
  });
});
