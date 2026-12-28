import { PDFHexString, PDFName, type PDFContext, type PDFDocument, type PDFRef } from "@cantoo/pdf-lib";
import type { Buffer as Shaper, Font } from "harfbuzzjs";
import { textPicture } from "@/lib/picture";
import { BASE_PATH } from "@/lib/site";
import { cssFamily, fontFiles, type Style } from "@/lib/type";

const LIBRARY = `${BASE_PATH}/harfbuzz/index.mjs`; // served as it is, because the bundler can't handle its code for Node

/** One of our fonts, with the letters used so far. */
type Face = {
  name: string;
  bytes: Uint8Array;
  font: Font;
  /** Thousandths of the letter height in one unit of the font. */
  scale: number;
  has: Set<number>;
  /** Each letter in the file: a shape of the font, and the text it stands for. */
  letters: { glyph: number; text: string; width: number }[];
  numbers: Map<string, number>;
  ref: PDFRef;
};
type Subsetter = {
  memory: WebAssembly.Memory;
  _initialize?: () => void;
  malloc: (size: number) => number;
  free: (at: number) => void;
} & Record<`hb_${string}`, (...args: number[]) => number>;

export const hex = (text: string) => Array.from({ length: text.length }, (_, i) => text.charCodeAt(i).toString(16).padStart(4, "0")).join("");
const fetched = async (path: string) => {
  const answer = await fetch(path);
  if (!answer.ok) throw new Error(`${path} couldn't be loaded.`);
  return answer.arrayBuffer();
};

export type Plain = boolean | "unjoined";

/** The name for a font or picture in the list that the text is written with. */
export type NameFor = (kind: "Font" | "XObject", ref: PDFRef) => PDFName;

/** Shapes text the way the browser does, Bangla conjuncts included, and stores it with only the letters it uses. */
export async function openTypesetter(doc: PDFDocument) {
  const { context } = doc;
  const { Blob, Buffer, Face: FontFile, Feature, Font, shape } = await (import(/* turbopackIgnore: true */ LIBRARY) as Promise<typeof import("harfbuzzjs")>);
  const faces = new Map<string, Face>();
  const [kern, ...joins] = ["kern", "liga", "clig"].map((name) => new Feature(name, 0));

  async function open(path: string) {
    const known = faces.get(path);
    if (known) return known;
    const bytes = new Uint8Array(await fetched(path));
    const file = new FontFile(new Blob(bytes));
    const name = path.split("/").pop()!.replace(/\.ttf$/, "").replace("_400Regular", "").replace("_700Bold", "-Bold").replace("_Italic", "-Italic");
    const face = { name, bytes, font: new Font(file), scale: 1000 / file.upem, has: new Set(file.collectUnicodes()), letters: [{ glyph: 0, text: "", width: 0 }], numbers: new Map<string, number>(), ref: context.nextRef() };
    faces.set(path, face);
    return face;
  }

  /** Splits text where the font changes. A part that neither font can write has no face. */
  function runsOf(text: string, style: Face[]) {
    const runs: { face?: Face; text: string }[] = [];
    for (const { segment } of new Intl.Segmenter().segment(text)) {
      const points = [...segment].map((char) => char.codePointAt(0)!);
      const seen = points.filter((point) => point !== 0x200c && point !== 0x200d && point !== 0xfe0e && point !== 0xfe0f); // these only change the letters around them
      const face = seen.length ? style.find(({ has }) => seen.every((point) => has.has(point))) : runs.at(-1)?.face;
      if (runs.length && runs.at(-1)!.face === face) runs.at(-1)!.text += segment;
      else runs.push({ face, text: segment });
    }
    return runs;
  }

  function numberOf(face: Face, glyph: number, text: string, width: number) {
    const key = `${glyph} ${text}`;
    let number = face.numbers.get(key);
    if (number === undefined) {
      number = face.letters.push({ glyph, text, width }) - 1;
      face.numbers.set(key, number);
    }
    return number.toString(16).padStart(4, "0");
  }

  /** For letters that our fonts don't have, such as emoji. The browser draws them with the device's own. */
  async function picture(text: string, { family, bold, italic, color }: Style & { color: string }, size: number, x: number, y: number, nameFor: NameFor) {
    const scale = 6;
    const { png, width, height, descent } = await textPicture(text, size * scale, color, `${italic ? "italic " : ""}${bold ? 700 : 400}`, cssFamily(family));
    const { ref } = await doc.embedPng(png);
    const drawn = `q ${[width / scale, 0, 0, height / scale, x, y - descent / scale].map((value) => value.toFixed(3)).join(" ")} cm ${nameFor("XObject", ref)} Do Q\n`;
    return { drawn, wide: width / scale };
  }

  return {
    /** The commands that write one row, starting at x,y. The color must be set already. `spacing` is extra room after each letter, and `plain` writes letters without moving or joining pairs, or only without joining them. */
    async write(text: string, style: Style & { color: string }, size: number, x: number, y: number, nameFor: NameFor, spacing = 0, plain: Plain = false) {
      const faces = await Promise.all(fontFiles(style).map(open));
      // Scripts that run from right to left change the order of the whole row.
      const runs = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefe]/.test(text) ? [{ face: undefined, text }] : runsOf(text, faces);
      let result = "";
      for (const { face, text: run } of runs) {
        if (!face) {
          const { drawn, wide } = await picture(run, style, size, x, y, nameFor);
          result += drawn;
          x += wide;
          continue;
        }
        const buffer: Shaper = new Buffer();
        buffer.addText(run);
        buffer.guessSegmentProperties();
        shape(face.font, buffer, plain === "unjoined" ? joins : plain ? [kern, ...joins] : undefined);
        const infos = buffer.getGlyphInfos();
        const places = buffer.getGlyphPositions();
        const starts = [...new Set(infos.map(({ cluster }) => cluster)), run.length];
        result += `BT\n${nameFor("Font", face.ref)} ${size} Tf 1 0 0 1 ${x.toFixed(3)} ${y.toFixed(3)} Tm `;
        let [pen, drawn, rise] = [0, 0, 0]; // where the next letter belongs, and where the file would put it
        for (let i = 0; i < infos.length; ) {
          const { cluster } = infos[i];
          const meaning = run.slice(cluster, starts[starts.indexOf(cluster) + 1]);
          const last = infos.findLastIndex((info) => info.cluster === cluster);
          const noted = last > i; // several shapes stand for one text, so it's stored next to them
          result += noted ? `/Span <</ActualText <feff${hex(meaning)}>>> BDC [` : "[";
          // Readers that ignore the stored text get it from the shapes, one letter from each, in the order of speech.
          const chars = [...meaning];
          for (; i <= last; i++) {
            const { xAdvance, xOffset, yOffset } = places[i];
            const width = Math.round(face.font.glyphHAdvance(infos[i].codepoint) * face.scale);
            if (yOffset !== rise) result += `] TJ ${((yOffset * face.scale * size) / 1000).toFixed(3)} Ts [`;
            rise = yOffset;
            const shift = Math.round(drawn - pen - xOffset * face.scale);
            if (shift) result += shift;
            result += `<${numberOf(face, infos[i].codepoint, i < last ? (chars.shift() ?? "") : chars.join(""), width)}>`;
            drawn += width - shift;
            pen += xAdvance * face.scale;
          }
          result += noted ? "] TJ EMC " : "] TJ ";
          pen += (spacing * 1000) / size;
        }
        result += `${rise ? "0 Ts " : ""}ET\n`;
        x += (pen * size) / 1000;
      }
      return result;
    },

    /** Puts the fonts in the file. */
    async finish() {
      if (!faces.size) return;
      const { instance } = await WebAssembly.instantiate(await fetched(`${BASE_PATH}/harfbuzz/harfbuzz-subset.wasm`));
      const subsetter = instance.exports as unknown as Subsetter;
      subsetter._initialize?.();
      for (const face of faces.values()) embed(context, face, subset(subsetter, face));
    },
  };
}

const tag = (name: string) => [...name].reduce((sum, char) => sum * 256 + char.charCodeAt(0), 0);

/** The font with only the shapes that were used. They keep their numbers. */
function subset(hb: Subsetter, { bytes, letters }: Face) {
  const at = hb.malloc(bytes.length);
  new Uint8Array(hb.memory.buffer).set(bytes, at);
  const blob = hb.hb_blob_create(at, bytes.length, 2, 0, 0);
  const font = hb.hb_face_create(blob, 0);
  const input = hb.hb_subset_input_create_or_fail();
  hb.hb_subset_input_set_flags(input, 0x242); // keep the numbers and the empty box, and don't add shapes that might replace others
  for (const { glyph } of letters) hb.hb_set_add(hb.hb_subset_input_glyph_set(input), glyph);
  for (const table of ["GSUB", "GPOS", "GDEF"]) hb.hb_set_add(hb.hb_subset_input_set(input, 3), tag(table)); // the letters are already in place
  const small = hb.hb_subset_or_fail(font, input);
  if (!small) throw new Error("The font couldn't be made smaller.");
  const result = hb.hb_face_reference_blob(small);
  const start = hb.hb_blob_get_data(result, 0);
  const copy = new Uint8Array(hb.memory.buffer).slice(start, start + hb.hb_blob_get_length(result));
  for (const [free, what] of [["hb_blob_destroy", result], ["hb_face_destroy", small], ["hb_subset_input_destroy", input], ["hb_face_destroy", font], ["hb_blob_destroy", blob]] as const) hb[free](what);
  hb.free(at);
  return copy;
}

function embed(context: PDFContext, { name, font, scale, letters, ref }: Face, file: Uint8Array) {
  const { ascender, descender } = font.hExtents();
  const head = font.face.referenceTable("head")!;
  const view = new DataView(head.buffer, head.byteOffset);
  const bounds = [36, 38, 40, 42].map((at) => Math.round(view.getInt16(at) * scale));
  // Six letters that differ for each set of shapes, so that apps don't mix up two parts of the same font.
  let mix = letters.reduce((sum, { glyph }) => (sum * 31 + glyph) % 308915776, 7);
  const prefix = Array.from({ length: 6 }, () => ((mix = Math.floor(mix / 26) + 11), String.fromCharCode(65 + (mix % 26)))).join("");
  const fullName = PDFName.of(`${prefix}+${name}`);

  const shapes = new Uint8Array(letters.length * 2);
  letters.forEach(({ glyph }, i) => shapes.set([glyph >> 8, glyph & 255], i * 2));
  const lines = letters.map(({ text }, i) => `<${i.toString(16).padStart(4, "0")}> <${hex(text)}>`).slice(1);
  let meaning = "/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /Text def /CMapType 2 def\n1 begincodespacerange <0000> <ffff> endcodespacerange\n";
  for (let i = 0; i < lines.length; i += 100) meaning += `${Math.min(100, lines.length - i)} beginbfchar\n${lines.slice(i, i + 100).join("\n")}\nendbfchar\n`;
  meaning += "endcmap CMapName currentdict /CMap defineresource pop end end";

  const italic = name.includes("Italic");
  const descriptor = context.register(
    context.obj({
      Type: "FontDescriptor", FontName: fullName, Flags: italic ? 68 : 4, FontBBox: bounds, ItalicAngle: italic ? -12 : 0,
      Ascent: Math.round(ascender * scale), Descent: Math.round(descender * scale), CapHeight: 700, StemV: name.includes("Bold") ? 140 : 80,
      FontFile2: context.register(context.flateStream(file, { Length1: file.length })),
    }),
  );
  const child = context.register(
    context.obj({
      Type: "Font", Subtype: "CIDFontType2", BaseFont: fullName, CIDSystemInfo: { Registry: PDFHexString.of("41646f6265"), Ordering: PDFHexString.of("4964656e74697479"), Supplement: 0 },
      FontDescriptor: descriptor, DW: 0, W: [0, letters.map(({ width }) => width)], CIDToGIDMap: context.register(context.flateStream(shapes)),
    }),
  );
  context.assign(ref, context.obj({ Type: "Font", Subtype: "Type0", BaseFont: fullName, Encoding: "Identity-H", DescendantFonts: [child], ToUnicode: context.register(context.flateStream(meaning)) }));
}
