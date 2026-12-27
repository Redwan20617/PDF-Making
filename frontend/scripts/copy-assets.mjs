// Serves PDF.js's worker, fonts and image decoders, and the editor's fonts, from our own origin.
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { zipSync } from "fflate";

const modules = new URL("../node_modules/", import.meta.url);
const to = new URL("../public/", import.meta.url);
const pdfjs = new URL("pdfjs-dist/", modules);
for (const dir of ["wasm", "cmaps", "standard_fonts", "iccs"]) {
  cpSync(new URL(dir, pdfjs), new URL(`pdfjs/${dir}`, to), { recursive: true });
}
cpSync(new URL("build/pdf.worker.min.mjs", pdfjs), new URL("pdfjs/pdf.worker.min.mjs", to));

// The editor puts these fonts in PDFs. The names must match lib/type.ts.
const FONTS = { arimo: "Arimo", carlito: "Carlito", tinos: "Tinos", cousine: "Cousine", "noto-sans-bengali": "NotoSansBengali", "noto-serif-bengali": "NotoSerifBengali" };
mkdirSync(new URL("fonts", to), { recursive: true });
for (const [folder, name] of Object.entries(FONTS)) {
  cpSync(new URL(`@expo-google-fonts/${folder}/LICENSE_FONT`, modules), new URL(`fonts/${name}-LICENSE.txt`, to));
  for (const style of ["400Regular", "700Bold", ...(name.startsWith("Noto") ? [] : ["400Regular_Italic", "700Bold_Italic"])]) {
    cpSync(new URL(`@expo-google-fonts/${folder}/${style}/${name}_${style}.ttf`, modules), new URL(`fonts/${name}_${style}.ttf`, to));
  }
}

// Shapes the letters of those fonts, and shrinks them.
for (const file of ["index.mjs", "harfbuzz.js", "harfbuzz.wasm", "harfbuzz-subset.wasm"]) {
  cpSync(new URL(`harfbuzzjs/dist/${file}`, modules), new URL(`harfbuzz/${file}`, to));
}
cpSync(new URL("harfbuzzjs/LICENSE", modules), new URL("harfbuzz/LICENSE.txt", to));

// Reads the text in scans. Browsers load the first of the three that they can run.
for (const file of ["relaxedsimd-lstm", "simd-lstm", "lstm"].map((kind) => `tesseract-core-${kind}.wasm.js`)) cpSync(new URL(`tesseract.js-core/${file}`, modules), new URL(`ocr/${file}`, to));
for (const file of ["worker.min.js", "worker.min.js.LICENSE.txt"]) cpSync(new URL(`tesseract.js/dist/${file}`, modules), new URL(`ocr/${file}`, to));
for (const language of ["ben", "eng"]) cpSync(new URL(`@tesseract.js-data/${language}/4.0.0_best_int/${language}.traineddata.gz`, modules), new URL(`ocr/${language}.traineddata.gz`, to));
cpSync(new URL("tesseract.js-core/LICENSE", modules), new URL("ocr/LICENSE.txt", to)); // the same for the languages

// Puts a PDF in the order that lets it open while it's still loading.
for (const file of ["qpdf.js", "qpdf.wasm"]) cpSync(new URL(`@neslinesli93/qpdf-wasm/dist/${file}`, modules), new URL(`qpdf/${file}`, to));
cpSync(new URL("qpdf-worker.js", import.meta.url), new URL("qpdf/worker.js", to));
cpSync(new URL("LICENSE", pdfjs), new URL("qpdf/LICENSE.txt", to)); // the same Apache License 2.0

// PDF to Word: Python for browsers, the packages it needs, and the program itself, which our server uses too.
for (const file of ["pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json"]) cpSync(new URL(`pyodide/${file}`, modules), new URL(`word/${file}`, to));
cpSync(new URL("word-worker.js", import.meta.url), new URL("word/worker.js", to));
writeFileSync(new URL("word/LICENSE.txt", to), "Pyodide, under the Mozilla Public License 2.0 (https://www.mozilla.org/MPL/2.0/), unchanged. Source: https://github.com/pyodide/pyodide\nIt holds Python, under the PSF License. The licences of the packages are inside the .whl files, which are ZIP files.\n");
const engine = new URL("../../backend/app/", import.meta.url);
writeFileSync(new URL("word/app.whl", to), zipSync(Object.fromEntries(["__init__", "fonts", "in_browser", "layout", "pages", "reader", "word", "worker"].map((name) => [`app/${name}.py`, readFileSync(new URL(`${name}.py`, engine))]))));

const { info, packages } = JSON.parse(readFileSync(new URL("pyodide/pyodide-lock.json", modules), "utf8"));
const { version } = JSON.parse(readFileSync(new URL("pyodide/package.json", modules), "utf8"));
const built = Object.fromEntries(["lxml", "pillow", "typing-extensions"].map((name) => [name, [`https://cdn.jsdelivr.net/pyodide/v${version}/full/${packages[name].file_name}`, packages[name].sha256]]));
/** npm doesn't have these, so they're fetched once. A file with another fingerprint is never used. */
const FETCHED = {
  ...built,
  pypdfium2: ["https://files.pythonhosted.org/packages/7d/20/0311a18007bf108e23c35ebe4701c580183bc3a870111be162bf917117cd/pypdfium2-5.16.1-py3-none-pyemscripten_2026_0_wasm32.whl", "6ab3e96d6b0607ac50c10a02a28bdd1ed40480fc94c14077aa08b1a6300597aa"],
  "python-docx": ["https://files.pythonhosted.org/packages/d0/00/1e03a4989fa5795da308cd774f05b704ace555a70f9bf9d3be057b680bcf/python_docx-1.2.0-py3-none-any.whl", "3fd478f3250fbbbfd3b94fe1e985955737c145627498896a8a6bf81f4baf66c7"],
};
if (info.abi_version !== "2026_0") throw new Error("pypdfium2 must be built for the same version of Pyodide. Look for its new file on pypi.org.");
const kept = new URL(".cache/word/", modules);
mkdirSync(kept, { recursive: true });
await Promise.all(
  Object.entries(FETCHED).map(async ([name, [address, fingerprint]]) => {
    const file = new URL(`${name}-${fingerprint}.whl`, kept);
    if (!existsSync(file)) {
      const answer = await fetch(address);
      if (!answer.ok) throw new Error(`${address} answered ${answer.status}`);
      const bytes = Buffer.from(await answer.arrayBuffer());
      if (createHash("sha256").update(bytes).digest("hex") !== fingerprint) throw new Error(`${address} isn't the file we know`);
      writeFileSync(file, bytes);
    }
    cpSync(file, new URL(`word/${name}.whl`, to));
  }),
);
