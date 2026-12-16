// What a paper is to the screens: its kind's name, where its original is
// kept, its pages one after another across its files, and a first guess at
// its name and kind from a file's name. The papers come from the core
// (crates/core/src/papers).

import type { Crumb, Paper, PaperFile, PaperKind } from "../api";
import { placeLabel } from "../format";

export const KINDS: { id: PaperKind; name: string; one: string }[] = [
  { id: "identity", name: "Identity", one: "Identity" },
  { id: "home", name: "Home", one: "Home" },
  { id: "money", name: "Money", one: "Money" },
  { id: "insurance", name: "Insurance", one: "Insurance" },
  { id: "health", name: "Health", one: "Health" },
  { id: "car", name: "Car", one: "Car" },
  { id: "work", name: "Work and school", one: "Work" },
  { id: "manuals", name: "Manuals", one: "Manual" },
  { id: "receipts", name: "Receipts", one: "Receipt" },
  { id: "other", name: "Other", one: "Other" },
];

export const kindOne = (kind: PaperKind) => KINDS.find((k) => k.id === kind)?.one ?? kind;

/** "Office › Desk › Top drawer": where its original is kept, or null. */
export function keptIn(path: Crumb[]): string | null {
  return path.length ? placeLabel(path) : null;
}

export const isPdf = (f: PaperFile) => f.mime === "application/pdf" || /\.pdf$/i.test(f.fileName);
export const isPicture = (f: PaperFile) => !!f.mime?.startsWith("image/");

/** One page of a paper: which file it's in, and which page of that file, from 1. */
export interface PageRef {
  file: PaperFile;
  page: number;
}

/**
 * Its pages one after another: every page of each PDF, then each photo. A
 * PDF that hasn't been read yet counts as one page until it is.
 */
export function pagesOf(paper: Paper): PageRef[] {
  return paper.files.flatMap((file) => {
    const n = isPdf(file) || isPicture(file) ? Math.max(1, file.pages ?? 1) : 0;
    return Array.from({ length: n }, (_, i) => ({ file, page: i + 1 }));
  });
}

/** Where a found page is among its pages, from 0; 0 when it isn't. */
export function pageIndex(paper: Paper, fileId: string | null, page: number | null): number {
  if (!fileId || page == null) return 0;
  return Math.max(
    0,
    pagesOf(paper).findIndex((p) => p.file.id === fileId && p.page === page),
  );
}

/** PDFs whose words haven't been read yet. */
export const unread = (paper: Paper) => paper.files.filter((f) => isPdf(f) && !f.readBy);

/** What a file's name says the paper is: "Home insurance policy 2026.pdf" is "Home insurance policy 2026". */
export function titleFrom(fileName: string): string {
  const bare = fileName
    .replace(/\.[a-z0-9]{1,5}$/i, "")
    .replace(/_+/g, " ")
    // A hyphen between words is a space; one in a date stays.
    .replace(/(?<!\d)-|-(?!\d)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!bare || /^(img|dsc|scan|pxl|photo|document|doc)[\s\d]*$/i.test(bare)) return "";
  return bare.charAt(0).toUpperCase() + bare.slice(1);
}

const GUESSES: [RegExp, PaperKind][] = [
  [/passport|identity|\bid\b|birth|marriage|licen[cs]e|residence|visa/i, "identity"],
  [/insur|polic(y|ies)|\bcover\b/i, "insurance"],
  [/manual|instructions|guide|handbook/i, "manuals"],
  [/receipt|invoice|\border\b|purchase|warrant|guarantee/i, "receipts"],
  [/lease|tenancy|\brent\b|deeds?\b|mortgage|energy|electric|\bgas\b|\bwater\b|council|boiler/i, "home"],
  [/\bbank|statement|\btax\b|pay ?slip|pension|salary|\bloan/i, "money"],
  [/vaccin|prescription|medical|health|doctor|dental|hospital/i, "health"],
  [/\bcars?\b|vehicle|registration|inspection|\bmot\b|road tax/i, "car"],
  [/contract|diploma|degree|certificate|school|employ|\bwork\b/i, "work"],
];

/** A first guess at its kind from a file's name, or null. */
export function kindFrom(fileName: string): PaperKind | null {
  return GUESSES.find(([words]) => words.test(fileName))?.[1] ?? null;
}

/** Where on the house an original is kept: its level, room, zone and furniture, as far as it says. */
export function spotOf(path: Crumb[]) {
  const of = (kind: Crumb["kind"]) => path.find((c) => c.kind === kind)?.id ?? null;
  return { levelId: of("level"), roomId: of("room"), zoneId: of("zone"), furnitureId: of("furniture") };
}
