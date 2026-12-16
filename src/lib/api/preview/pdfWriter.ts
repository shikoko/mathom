// A small PDF writer for the browser preview's stand-in papers: A4 pages of
// text in the standard fonts every PDF reader has, with filled boxes and
// lines. Made as the preview starts, so the dates on them count from today
// like the rest of the preview, and pdf.js reads real pages.

/** Page size, in points. */
export const A4 = { w: 595, h: 842 };

export type Font = "regular" | "bold" | "mono";

const FONTS: Record<Font, { name: string; base: string; width: number }> = {
  regular: { name: "F1", base: "Helvetica", width: 0.5 },
  bold: { name: "F2", base: "Helvetica-Bold", width: 0.55 },
  mono: { name: "F3", base: "Courier", width: 0.6 },
};

/** Windows-1252 bytes for the characters past Latin-1 that papers use. */
const WIN: Record<string, number> = {
  "€": 0x80, "‚": 0x82, "„": 0x84, "…": 0x85, "•": 0x95, "–": 0x96, "—": 0x97,
  "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "™": 0x99,
};

/** A string as the standard fonts' WinAnsi bytes, escaped for a PDF. */
function pdfString(text: string): string {
  let out = "";
  for (const ch of text) {
    const code = WIN[ch] ?? ch.codePointAt(0) ?? 63;
    if (ch === "\\" || ch === "(" || ch === ")") out += `\\${ch}`;
    else if (code >= 32 && code < 127) out += ch;
    else if (code < 256) out += `\\${code.toString(8).padStart(3, "0")}`;
    else out += "?";
  }
  return `(${out})`;
}

/** "#2d6a73" as PDF colour numbers. */
function rgb(hex: string): string {
  const n = parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => (c / 255).toFixed(3)).join(" ");
}

/** About how wide a run of text is, for wrapping. */
export function textWidth(text: string, size: number, font: Font = "regular"): number {
  return text.length * size * FONTS[font].width;
}

/** One page. Positions are in points from its top left. */
export class PdfPage {
  private ops: string[] = [];

  text(x: number, y: number, text: string, size = 10, font: Font = "regular", colour = "#1a1a1a") {
    this.ops.push(`BT /${FONTS[font].name} ${size} Tf ${rgb(colour)} rg ${x} ${A4.h - y} Td ${pdfString(text)} Tj ET`);
  }

  box(x: number, y: number, w: number, h: number, colour: string) {
    this.ops.push(`${rgb(colour)} rg ${x} ${A4.h - y - h} ${w} ${h} re f`);
  }

  line(x1: number, y1: number, x2: number, y2: number, colour = "#999999", width = 0.6) {
    this.ops.push(`${rgb(colour)} RG ${width} w ${x1} ${A4.h - y1} m ${x2} ${A4.h - y2} l S`);
  }

  /** Writes `text` wrapped to `width`; returns the y below it. */
  wrap(x: number, y: number, width: number, text: string, size = 10, font: Font = "regular", colour?: string) {
    const lead = size * 1.45;
    let line = "";
    for (const word of text.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (line && textWidth(next, size, font) > width) {
        this.text(x, y, line, size, font, colour);
        y += lead;
        line = word;
      } else {
        line = next;
      }
    }
    if (line) this.text(x, y, line, size, font, colour);
    return y + lead;
  }

  get content(): string {
    return this.ops.join("\n");
  }
}

/** The pages as a PDF file. */
export function makePdf(pages: PdfPage[]): Blob {
  const objects: string[] = [];
  // Object numbers count from 1.
  const add = (body: string) => objects.push(body);
  const catalog = add("<< /Type /Catalog /Pages 2 0 R >>");
  add(""); // The page tree, written once the pages are.
  const fonts = Object.values(FONTS).map((f) =>
    add(`<< /Type /Font /Subtype /Type1 /BaseFont /${f.base} /Encoding /WinAnsiEncoding >>`),
  );
  const fontRefs = Object.values(FONTS)
    .map((f, i) => `/${f.name} ${fonts[i]} 0 R`)
    .join(" ");
  const kids = pages.map((page) => {
    const stream = add(`<< /Length ${page.content.length} >>\nstream\n${page.content}\nendstream`);
    return add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.w} ${A4.h}] /Resources << /Font << ${fontRefs} >> >> /Contents ${stream} 0 R >>`,
    );
  });
  objects[1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("");
  out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Blob([out], { type: "application/pdf" });
}
