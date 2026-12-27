import { PDFArray, PDFDict, PDFName } from "@cantoo/pdf-lib";
import { isBijoy } from "@/lib/office";
import { openPdf } from "./document";
import { listed, resourcesOf } from "./resources";

const key = PDFName.of;
/** `pages` count from 0. */
export type FontIn = {
  name: string;
  type: string;
  /** Whether its letters are in the file. `some`: only the ones that are used. */
  embedded: "all" | "some" | "no";
  /** Whether the file says which letters its shapes are, so that they can be searched and copied. */
  readable: boolean;
  /** An old Bangla font, which stores other letters than it shows. */
  old: boolean;
  pages: number[];
};

const TYPES: Record<string, string> = { Type0: "Many letters", Type1: "Type 1", MMType1: "Type 1", TrueType: "TrueType", Type3: "Drawn letters", CIDFontType0: "OpenType", CIDFontType2: "TrueType" };
const textIn = (dict: PDFDict, name: string) => {
  const value = dict.lookup(key(name));
  return value instanceof PDFName ? value.decodeText() : "";
};

/** Every font that the pages can use. */
export async function fontsIn(file: File, password?: string): Promise<FontIn[]> {
  const doc = await openPdf(file, password);
  const known = new Map<string, FontIn>();
  doc.getPages().forEach((page, index) => {
    for (const font of resourcesOf(page).flatMap((resources) => listed(resources, "Font"))) {
      if (!(font instanceof PDFDict)) continue;
      const children = font.lookup(key("DescendantFonts"));
      const child = children instanceof PDFArray ? children.lookup(0) : undefined;
      const inner = child instanceof PDFDict ? child : font; // the part with the letters
      const about = inner.lookup(key("FontDescriptor"));
      const kind = textIn(inner, "Subtype");
      const stored = textIn(font, "BaseFont");
      const name = stored.replace(/^[A-Z]{6}\+/, "") || "No name";
      const embedded = kind === "Type3" || (about instanceof PDFDict && ["FontFile", "FontFile2", "FontFile3"].some((part) => about.has(key(part)))) ? (kind === "Type3" || /^[A-Z]{6}\+/.test(stored) ? "some" : "all") : "no";
      const old = isBijoy(name.replace(/[-,].*$/, ""));
      // Simple fonts without a list of their own use a known one, unless they hold symbols or shapes of their own.
      const readable = !old && (font.has(key("ToUnicode")) || (font === inner && kind !== "Type3" && (font.has(key("Encoding")) || embedded === "no")));
      const id = `${name} ${kind} ${embedded} ${readable}`;
      const same = known.get(id) ?? { name, type: TYPES[kind] ?? kind, embedded, readable, old, pages: [] };
      if (same.pages.at(-1) !== index) same.pages.push(index);
      known.set(id, same);
    }
  });
  return [...known.values()].sort((a, b) => a.name.localeCompare(b.name));
}
