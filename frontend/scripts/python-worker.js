// Runs Python beside the page, with the program that our server has for PDF to Word, Excel and PowerPoint. Copied to public/python/ by copy-assets.mjs.
import { loadPyodide } from "./pyodide.mjs";

const PACKAGES = ["pypdfium2.whl", "lxml.whl", "pillow.whl", "python-docx.whl", "typing-extensions.whl", "openpyxl.whl", "et-xmlfile.whl", "python-pptx.whl", "xlsxwriter.whl", "app.whl"];
/** backend/app/fonts.py measures text with the fonts on our server. These are as wide, letter by letter. */
const FONTS = { Arimo: "LiberationSans", Tinos: "LiberationSerif", Cousine: "LiberationMono", Carlito: "Carlito" };
const STYLES = { "400Regular": "Regular", "700Bold": "Bold", "400Regular_Italic": "Italic", "700Bold_Italic": "BoldItalic" };

async function load(name) {
  const answer = await fetch(new URL(name, import.meta.url));
  if (!answer.ok) throw new Error(`${name}: ${answer.status}`);
  return answer.arrayBuffer();
}

async function start() {
  const [python, ...packages] = await Promise.all([loadPyodide({ stdout: (line) => line.startsWith("{") && postMessage({ progress: JSON.parse(line) }) }), ...PACKAGES.map(load)]);
  for (const bytes of packages) python.unpackArchive(bytes, "wheel");
  python.FS.mkdirTree("/usr/share/fonts");
  for (const [font, name] of Object.entries(FONTS))
    for (const [from, style] of Object.entries(STYLES)) python.FS.createLazyFile("/usr/share/fonts", `${name}-${style}.ttf`, new URL(`../fonts/${font}_${from}.ttf`, import.meta.url).href, true, false); // fetched when it's opened
  return { FS: python.FS, engine: python.pyimport("app.in_browser") };
}

/** What Python can't do here, for scans: start Tesseract, and join the letters of a Bangla word. Both have to answer at once, so tesseract.js, which answers later, can't be used. */
async function startReader(FS) {
  let startCore;
  globalThis.define = Object.assign((_, core) => (startCore = core()), { amd: true }); // Tesseract's file is a script that hands itself to this
  const faster = WebAssembly.validate(Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 15, 1, 13, 0, 65, 1, 253, 15, 65, 2, 253, 15, 253, 128, 2, 11));
  const [core] = await Promise.all([
    import(`../ocr/tesseract-core-${faster ? "relaxed" : ""}simd-lstm.wasm.js`).then(() => startCore({ print() {}, printErr() {} })), // the same one that OCR PDF takes
    ...["400Regular", "700Bold"].map(async (style) => self.fonts.add(await new FontFace("Bangla", await load(`../fonts/NotoSerifBengali_${style}.ttf`), { weight: style.slice(0, 3) }).load())),
  ]);
  for (const [language, name] of [["ben", "ben"], ["eng", "eng-fast"]]) {
    const data = await load(`../ocr/${name}.traineddata.gz`);
    const packed = new Uint8Array(data)[0] === 31; // some hosts have unpacked it already
    core.FS.writeFile(`${language}.traineddata`, new Uint8Array(packed ? await new Response(new Response(data).body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer() : data));
  }

  const readers = {};
  const readerFor = (languages) => {
    const reader = new core.TessBaseAPI();
    if (reader.Init(null, languages, 1)) throw new Error("start");
    reader.SetVariable("user_defined_dpi", "200");
    return reader;
  };
  const letters = (words, sure = 0) => words.split("\n").reduce((sum, row) => sum + (row[0] === "5" && +row.split("\t")[10] >= sure ? row.split("\t")[11].trim().length : 0), 0);
  const pen = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
  return {
    /** Takes the names of pictures in Python's files. */
    read(pictures, languages, way) {
      const reader = (readers[languages] ??= readerFor(languages));
      reader.SetVariable("tessedit_pageseg_mode", way);
      const readOnce = (page) => {
        if (reader.SetImageFile(1, 0)) throw new Error("Tesseract can't open the picture");
        // shortcut: a pattern that looks like thousands of letters can take minutes. Add a time limit if visitors meet that. Cancel works at any time.
        reader.Recognize(null);
        return [reader.GetTSVText(page), reader.GetHOCRText(page)];
      };
      const pages = pictures.split(" ").map((picture, page) => {
        core.FS.writeFile("/input", FS.readFile(picture));
        const found = readOnce(page);
        if (way !== "3" || languages === "eng" || letters(found[0]) >= 200) return found;
        reader.SetVariable("pageseg_devanagari_split_strategy", "0"); // the same second try as in lib/pdf/read-scan.ts
        const again = readOnce(page);
        reader.SetVariable("pageseg_devanagari_split_strategy", "1");
        return letters(again[0], 80) > letters(found[0], 80) ? again : found;
      });
      return [0, 1].map((which) => pages.map((page) => page[which]).join(""));
    },
    /** A word in white on black, with 4 pixels around it. */
    draw(text, bold, size) {
      const font = `${bold ? "bold " : ""}${size}px Bangla`;
      pen.font = font;
      const ink = pen.measureText(text);
      const [left, top] = [Math.round(ink.actualBoundingBoxLeft) + 4, Math.round(ink.actualBoundingBoxAscent) + 4];
      const [width, height] = [left + Math.round(ink.actualBoundingBoxRight) + 4, top + Math.round(ink.actualBoundingBoxDescent) + 4];
      Object.assign(pen.canvas, { width, height }); // also empties it, and forgets the font
      pen.font = font;
      pen.fillText(text, left, top);
      const { data } = pen.getImageData(0, 0, width, height);
      return [Uint8Array.from({ length: width * height }, (_, i) => data[i * 4 + 3]), width, height];
    },
  };
}

const ready = start();
let reading;

onmessage = async ({ data: { file, options } }) => {
  try {
    const failed = () => Promise.reject(new Error("start"));
    const { FS, engine } = await ready.catch(failed);
    if (options.language) await (reading ??= startReader(FS).then((reader) => engine.read_with(reader))).catch(failed);
    FS.writeFile("/in.pdf", new Uint8Array(await file.arrayBuffer()));
    const result = JSON.parse(engine.to_office("/in.pdf", "/out", JSON.stringify(options)));
    postMessage(result.error ? result : { result, bytes: FS.readFile("/out") });
  } catch (error) {
    postMessage({ error: error.message === "start" ? "start" : "failed" });
  }
};
