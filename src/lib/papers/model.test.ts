import { describe, expect, it } from "vitest";
import type { Crumb, Paper, PaperFile } from "../api";
import { kindFrom, pageIndex, pagesOf, spotOf, titleFrom, unread } from "./model";
import { wordsAt } from "./pdf";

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
