// The assistant and papers in the browser preview: what it "reads" off the
// stand-ins (paperStandIns.ts), with the facts on the receipt photo boxed
// where they are, and answers to a few questions, quoted from the pages
// they're on. A paper it has no reading for reads as its first words, and a
// question it has no answer for isn't answered, as the real one does when
// the papers don't say. `?ai` before the `#` starts the preview with the
// assistant on, using Anthropic.

import type { AssistantSettings, PaperKind, PhotoBox } from "../types";
import { DAYS, onPaper } from "./paperStandIns";

export function startingAssistant(): AssistantSettings {
  return new URLSearchParams(location.search).has("ai")
    ? { on: true, provider: "anthropic", model: "claude-haiku-5-5", keys: { anthropic: { hint: "sk-ant-a…preview", kept: "system" } } }
    : { on: false, provider: null, model: null, keys: {} };
}

/** A fact as the preview reads it: on which page of the paper's first file, and where on a photo. */
export interface ReadFact {
  label: string;
  value: string;
  page: number;
  spot?: PhotoBox;
}

export interface Reading {
  kind?: PaperKind;
  title?: string;
  dated?: string;
  summary: string;
  facts: ReadFact[];
  /** The words on a photo of the paper. */
  photoWords?: string;
}

const spot = (x: number, y: number, w: number, h: number): PhotoBox => ({ x, y, w, h });

const RECEIPT_WORDS =
  "NORTHGATE HOME & ELECTRICAL · STORE 0412 14 Mill Lane · VAT 318 2271 04 28/11/2026 14:32 TILL 3 · #208841 " +
  "Kettle 1.7L brushed steel 39.99 Halden HK-170 · SN K7Q2-88415 Bluetooth speaker, grey 59.00 Soundwell Go 2 " +
  "LED desk lamp, black 34.50 Lumo Arc HDMI cable 2m 8.99 AA batteries x8 6.49 Carrier bag 0.40 TOTAL EUR 149.37 " +
  "CARD ****4821 149.37 Incl. VAT 23% 27.93 Keep this receipt for your guarantee. Returns within 30 days.";

const READINGS: Record<string, () => Reading> = {
  Passport: () => ({
    summary: `Alex Morgan's passport from the Republic of Utopia, valid for ten years; it ends on ${onPaper(DAYS.passport)}.`,
    facts: [
      { label: "Nationality", value: "Utopian", page: 1 },
      { label: "Date of birth", value: "14 MAR 1990", page: 1 },
      { label: "Place of birth", value: "Northbridge", page: 1 },
    ],
  }),
  "Tenancy agreement": () => ({
    summary: "A 24-month tenancy of Flat 4, 12 Quayside Road. Either tenant can leave after six months with two months' notice in writing.",
    facts: [
      { label: "Rent", value: "€1,150 per month", page: 1 },
      { label: "Deposit", value: "€2,300", page: 1 },
      { label: "Notice to leave", value: "two months' notice in writing", page: 2 },
      { label: "Landlord's visits", value: "24 hours' notice", page: 2 },
    ],
  }),
  "Home insurance policy": () => ({
    summary: "Covers the flat's contents up to €40,000 and renews by itself each year. The excess is €250, or €350 for escape of water.",
    facts: [
      { label: "Excess", value: "€250", page: 1 },
      { label: "Escape of water excess", value: "€350", page: 2 },
      { label: "Contents cover", value: "€40,000", page: 1 },
      { label: "Yearly premium", value: "€312.00", page: 1 },
      { label: "Claim within", value: "30 days", page: 2 },
    ],
  }),
  "Northgate receipt": () => ({
    dated: "2026-11-28",
    summary: "Six things from Northgate, €149.37 in all, paid by card. Returns within 30 days; keep it for the guarantee.",
    photoWords: RECEIPT_WORDS,
    facts: [
      { label: "Total", value: "EUR 149.37", page: 1, spot: spot(0.62, 0.578, 0.135, 0.028) },
      { label: "Paid on", value: "28/11/2026 14:32", page: 1, spot: spot(0.243, 0.306, 0.143, 0.022) },
      { label: "Receipt no.", value: "#208841", page: 1, spot: spot(0.666, 0.3, 0.08, 0.022) },
      { label: "Card", value: "****4821", page: 1, spot: spot(0.252, 0.614, 0.116, 0.022) },
      { label: "Returns", value: "Within 30 days", page: 1, spot: spot(0.405, 0.695, 0.198, 0.022) },
    ],
  }),
};

/** What the preview's assistant reads off a paper, from its title or its first page's words. */
export function readingOf(title: string, firstPage: string): Reading {
  const known = READINGS[title];
  if (known) return known();
  const first = firstPage.split(/(?<=[.!?])\s/)[0]?.trim() ?? "";
  return {
    summary: first ? first.slice(0, 160) : `A paper called ${title}.`,
    facts: [],
  };
}

/** An answer the preview can give: which paper, the page, and the words from it. */
interface Canned {
  title: string;
  page: number;
  short: string;
  said: string;
  quote: string;
}

const ANSWERS: [RegExp, () => Canned][] = [
  [
    /excess|escape of water/i,
    () => ({
      title: "Home insurance policy",
      page: 1,
      short: "€250",
      said: "The home insurance excess is €250, or €350 for escape of water.",
      quote: "Excess €250",
    }),
  ],
  [
    /passport/i,
    () => ({
      title: "Passport",
      page: 1,
      short: onPaper(DAYS.passport).replace(/^(\d+) (\w{3})\w* (\d+)$/, "$1 $2 $3"),
      said: `Alex's passport ends on ${onPaper(DAYS.passport)}.`,
      quote: "",
    }),
  ],
  [
    /notice|leave|move out/i,
    () => ({
      title: "Tenancy agreement",
      page: 2,
      short: "2 months",
      said: "After the first six months, you can leave the flat with two months' notice in writing.",
      quote: "not less than two months' notice in writing",
    }),
  ],
  [
    /descal/i,
    () => ({
      title: "Espresso machine manual",
      page: 2,
      short: "Every 3 months",
      said: "Descale the espresso machine every three months, or sooner where the water is hard.",
      quote: "Descale the machine every three months, or sooner where the water is hard.",
    }),
  ],
];

/** The preview's answer to a question, or null when its papers "don't say". */
export function cannedAnswer(question: string): Canned | null {
  return ANSWERS.find(([re]) => re.test(question))?.[1]() ?? null;
}
