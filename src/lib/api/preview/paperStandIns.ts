// The browser preview's stand-in papers: made-up passports, leases and
// policies for a made-up household, drawn as real PDFs (pdfWriter.ts) with
// dates counted from today, so the Papers screen reads, lights and finds
// words on them like it does on yours.

import type { PaperKind } from "../types";
import { A4, makePdf, PdfPage } from "./pdfWriter";

type Block =
  | { t: "brand"; name: string; sub: string; tone: string; mark: string }
  | { t: "h" | "h2" | "p" | "small"; text: string }
  | { t: "kv"; rows: [string, string][] }
  | { t: "mono"; lines: string[] }
  | { t: "sign"; names: string[] };

export interface StandIn {
  title: string;
  kind: PaperKind;
  forWhom?: string;
  issuer?: string;
  number?: string;
  /** Days from today. */
  dated?: number;
  ends?: number;
  /** Where the original is kept, as names from the home down, and a word on the spot. */
  kept?: string;
  keptNote?: string;
  /** The item and the renewal it goes with, by name. */
  item?: string;
  renewal?: string;
  fileName: string;
  /** Its pages, or "photo" for a phone photo of it. */
  pages: Block[][] | "photo";
}

const day = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d;
};
/** "18 February 2027", the way papers write dates. */
export const onPaper = (n: number) => day(n).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
const onId = (n: number) =>
  day(n).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }).toUpperCase();
const yymmdd = (n: number) => day(n).toISOString().slice(2, 10).replace(/-/g, "");

const P = 64;
const LEASE = 262;
const POLICY = 9;
const INSPECTION = 23;
/** Days from today to the passport's and the inspection's end, for what the assistant says of them. */
export const DAYS = { passport: P, inspection: INSPECTION };

export const STAND_INS: StandIn[] = [
  {
    title: "Passport", kind: "identity", forWhom: "Alex", issuer: "Passport Office", number: "X1234567",
    dated: P - 3652, ends: P, kept: "Office/Desk", keptNote: "Top drawer, grey folder", renewal: "Passport",
    fileName: "Passport scan.pdf",
    pages: [[
      { t: "brand", name: "Republic of Utopia", sub: "Passport · specimen for the MATHOM preview", tone: "#7a2e3a", mark: "RU" },
      { t: "kv", rows: [
        ["Type", "P"], ["Passport no.", "X1234567"], ["Surname", "MORGAN"], ["Given names", "ALEX JORDAN"],
        ["Nationality", "UTOPIAN"], ["Date of birth", "14 MAR 1990"], ["Place of birth", "NORTHBRIDGE"],
        ["Date of issue", onId(P - 3652)], ["Date of expiry", onId(P)], ["Authority", "PASSPORT OFFICE"],
      ] },
      { t: "mono", lines: ["P<UTOMORGAN<<ALEX<JORDAN<<<<<<<<<<<<<<<<<<<", `X1234567<4UTO9003148M${yymmdd(P)}6<<<<<<<<<<<<<<08`] },
    ]],
  },
  {
    title: "Tenancy agreement", kind: "home", forWhom: "Alex and Sam", issuer: "Harbour Lettings", number: "HL-2025-0317",
    dated: -480, ends: LEASE, kept: "Office/Bookshelf", keptNote: "Box file, front pocket",
    fileName: "Tenancy agreement signed.pdf",
    pages: [
      [
        { t: "brand", name: "Harbour Lettings", sub: "Assured shorthold tenancy agreement", tone: "#2d6a73", mark: "HL" },
        { t: "small", text: `Agreement no. HL-2025-0317 · dated ${onPaper(-480)}` },
        { t: "kv", rows: [
          ["Property", "Flat 4, 12 Quayside Road, Northbridge"], ["Landlord", "Harbour Lettings for P. Okafor"],
          ["Tenants", "Alex Morgan and Sam Morgan"], ["Term", "24 months"], ["Starting", onPaper(-468)],
          ["Ending", onPaper(LEASE)], ["Rent", "€1,150 per month"], ["Deposit", "€2,300"],
        ] },
        { t: "h2", text: "1. Rent" },
        { t: "p", text: "The Tenant pays the rent monthly in advance on the first day of each month by standing order to the account the Landlord names in writing." },
        { t: "h2", text: "2. Deposit" },
        { t: "p", text: "The deposit is held in a government-approved scheme and is returned within ten days of the end of the tenancy, less any amounts agreed or decided for damage or unpaid rent." },
      ],
      [
        { t: "h2", text: "3. Ending the tenancy" },
        { t: "p", text: "After the first six months, the Tenant may end this tenancy by giving the Landlord not less than two months' notice in writing, ending on the last day of a rental period." },
        { t: "h2", text: "4. Repairs" },
        { t: "p", text: "The Landlord keeps the structure, the heating and the hot water in repair. The Tenant reports any fault promptly and lets the Landlord in, with 24 hours' notice, to look and to repair." },
        { t: "h2", text: "5. Use of the property" },
        { t: "p", text: "The Tenant uses the property as a private home only, does not sublet it and keeps it clean and in good order." },
      ],
      [
        { t: "h2", text: "6. Pets" },
        { t: "p", text: "The Tenant may keep a pet only with the Landlord's written consent, which is not unreasonably withheld." },
        { t: "h2", text: "7. Signatures" },
        { t: "p", text: "Signed by the parties on the date written above." },
        { t: "sign", names: ["Alex Morgan", "Sam Morgan", "For Harbour Lettings"] },
      ],
    ],
  },
  {
    title: "Home insurance policy", kind: "insurance", issuer: "Lumen Mutual", number: "HC-448-2291",
    dated: POLICY - 365, ends: POLICY, kept: "Office/Bookshelf", keptNote: "Box file", renewal: "Home insurance",
    fileName: "Policy schedule 2026.pdf",
    pages: [
      [
        { t: "brand", name: "Lumen Mutual", sub: "Home insurance · policy schedule", tone: "#35558f", mark: "L" },
        { t: "kv", rows: [
          ["Policy no.", "HC-448-2291"], ["Policyholder", "Alex Morgan"], ["Address", "Flat 4, 12 Quayside Road, Northbridge"],
          ["Contents cover", "€40,000"], ["Single item limit", "€2,000"], ["Excess", "€250"],
          ["Yearly premium", "€312.00"], ["Renews", onPaper(POLICY)],
        ] },
        { t: "p", text: "Your policy renews by itself each year. If you don't want it to, tell us at any time up to the day before it renews." },
        { t: "small", text: "Items worth more than the single item limit must be named on the policy to be covered in full." },
      ],
      [
        { t: "h2", text: "Named items" },
        { t: "kv", rows: [["Laptop", "€2,400"], ["Mirrorless camera", "€2,100"]] },
        { t: "h2", text: "Escape of water" },
        { t: "p", text: "We cover damage caused by water escaping from pipes, tanks or a washing machine. The excess for escape of water is €350." },
        { t: "h2", text: "How to claim" },
        { t: "p", text: "Call us or claim online within 30 days. Keep receipts and photos of what you claim for." },
      ],
    ],
  },
  {
    title: "Electricity contract", kind: "home", issuer: "Northwind Energy", number: "NW-40021877", dated: -125, ends: 240,
    fileName: "Northwind welcome pack.pdf",
    pages: [[
      { t: "brand", name: "Northwind Energy", sub: "Welcome to Northwind", tone: "#3a7d5c", mark: "N" },
      { t: "p", text: "Dear Alex Morgan, thank you for switching. Here are the details of your electricity supply." },
      { t: "kv", rows: [
        ["Account no.", "NW-40021877"], ["Tariff", "Fixed 24"], ["Fixed until", onPaper(240)],
        ["Payment", "Monthly direct debit"], ["Meter", "Smart meter, read automatically"],
      ] },
      { t: "p", text: "We'll write to you about 49 days before your fixed price ends with our renewal prices. You can leave without an exit fee in the last 49 days." },
    ]],
  },
  {
    title: "Car inspection report", kind: "car", issuer: "Northbridge Test Centre", number: "IT-88213", dated: INSPECTION - 730,
    ends: INSPECTION, kept: "Hallway/Closet", keptNote: "Car folder", renewal: "Car inspection",
    fileName: "Inspection report.pdf",
    pages: [[
      { t: "brand", name: "Northbridge Test Centre", sub: "Vehicle inspection report", tone: "#8a5a1c", mark: "NT" },
      { t: "kv", rows: [
        ["Report no.", "IT-88213"], ["Vehicle", "Hatchback, petrol, 2019"], ["Registration", "NB 19 KTR"],
        ["Mileage", "41,220 km"], ["Result", "Pass"], ["Next inspection by", onPaper(INSPECTION)],
      ] },
      { t: "h2", text: "Advisories" },
      { t: "p", text: "Front tyres close to the legal limit. Slight play in the rear wiper arm. Brake discs lightly corroded." },
    ]],
  },
  {
    title: "Espresso machine manual", kind: "manuals", issuer: "Brava", item: "Espresso machine",
    fileName: "Brava Duo manual.pdf",
    pages: [
      [
        { t: "brand", name: "Brava Duo", sub: "Espresso machine · instructions for use", tone: "#4a4a4a", mark: "B" },
        { t: "h2", text: "Before the first use" },
        { t: "p", text: "Rinse the water tank and fill it with fresh cold water. Run two tanks of water through the steam wand and the group head to clean them." },
        { t: "h2", text: "Making coffee" },
        { t: "p", text: "Use 18 grams of finely ground coffee for a double shot. Tamp evenly and brew for 25 to 30 seconds." },
      ],
      [
        { t: "h2", text: "Descaling" },
        { t: "p", text: "Descale the machine every three months, or sooner where the water is hard. Use a descaling solution made for espresso machines, never vinegar." },
        { t: "h2", text: "Warranty" },
        { t: "p", text: "Two years from the day you bought it, with the receipt. Register it online for a third year." },
      ],
    ],
  },
  {
    title: "Northgate receipt", kind: "receipts", issuer: "Northgate", item: "HDMI cables (4)",
    fileName: "IMG_2041.jpg", pages: "photo",
  },
  {
    title: "Birth certificate", kind: "identity", forWhom: "Alex", issuer: "Northbridge Register Office", number: "B 0418831",
    dated: -12_700, kept: "Bedroom/Wardrobe", keptNote: "Fire safe",
    fileName: "Birth certificate.pdf",
    pages: [[
      { t: "brand", name: "Northbridge Register Office", sub: "Certified copy of an entry of birth", tone: "#5b3f7a", mark: "NR" },
      { t: "kv", rows: [
        ["Entry no.", "B 0418831"], ["Name", "Alex Jordan Morgan"], ["Date of birth", "14 March 1990"],
        ["Place of birth", "Northbridge General Hospital"], ["Mother", "Ruth Morgan"], ["Father", "Daniel Morgan"],
      ] },
      { t: "small", text: "Certified to be a true copy of an entry in a register in my custody." },
      { t: "sign", names: ["Deputy Registrar"] },
    ]],
  },
];

const MARGIN = 56;
const WIDTH = A4.w - MARGIN * 2;

function draw(blocks: Block[]): PdfPage {
  const page = new PdfPage();
  let y = MARGIN;
  for (const b of blocks) {
    if (b.t === "brand") {
      page.box(MARGIN, y, 34, 34, b.tone);
      page.text(MARGIN + 17 - b.mark.length * 4.4, y + 22, b.mark, 13, "bold", "#ffffff");
      page.text(MARGIN + 46, y + 15, b.name, 15, "bold", b.tone);
      page.text(MARGIN + 46, y + 30, b.sub, 9, "regular", "#666666");
      y += 48;
      page.line(MARGIN, y, A4.w - MARGIN, y, b.tone, 1.2);
      y += 22;
    } else if (b.t === "h") {
      y = page.wrap(MARGIN, y + 6, WIDTH, b.text, 18, "bold") + 4;
    } else if (b.t === "h2") {
      y = page.wrap(MARGIN, y + 8, WIDTH, b.text, 11.5, "bold") + 1;
    } else if (b.t === "p") {
      y = page.wrap(MARGIN, y, WIDTH, b.text, 10) + 4;
    } else if (b.t === "small") {
      y = page.wrap(MARGIN, y, WIDTH, b.text, 8, "regular", "#777777") + 4;
    } else if (b.t === "kv") {
      for (const [k, v] of b.rows) {
        page.text(MARGIN, y + 11, k, 8.5, "regular", "#777777");
        page.text(MARGIN + 150, y + 11, v, 10);
        y += 19;
        page.line(MARGIN, y, A4.w - MARGIN, y, "#dddddd", 0.5);
      }
      y += 14;
    } else if (b.t === "mono") {
      y += 12;
      page.box(MARGIN - 8, y - 4, WIDTH + 16, b.lines.length * 18 + 10, "#f1f1ec");
      for (const line of b.lines) page.text(MARGIN, (y += 18) - 4, line, 11.5, "mono");
      y += 16;
    } else if (b.t === "sign") {
      y += 34;
      b.names.forEach((name, i) => {
        const x = MARGIN + i * 160;
        page.line(x, y, x + 140, y, "#555555", 0.6);
        page.text(x, y + 13, name, 8.5, "regular", "#555555");
      });
      y += 30;
    }
  }
  return page;
}

/** A stand-in's pages as a PDF file. */
export const pdfOf = (s: StandIn) => (s.pages === "photo" ? null : makePdf(s.pages.map(draw)));
