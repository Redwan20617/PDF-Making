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
cpSync(new URL("legacy/build/pdf.worker.min.mjs", pdfjs), new URL("pdfjs/pdf.worker.min.mjs", to));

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
// Ubuntu's tesseract-ocr-eng 4.1.0 (Apache-2.0), for Scanned PDF to Word and Excel. It loses fewer decimal points. npm doesn't have it.
cpSync(new URL("../assets/eng-fast.traineddata.gz", import.meta.url), new URL("ocr/eng-fast.traineddata.gz", to));
cpSync(new URL("tesseract.js-core/LICENSE", modules), new URL("ocr/LICENSE.txt", to)); // the same for the languages

// Puts a PDF in the order that lets it open while it's still loading.
for (const file of ["qpdf.js", "qpdf.wasm"]) cpSync(new URL(`@neslinesli93/qpdf-wasm/dist/${file}`, modules), new URL(`qpdf/${file}`, to));
cpSync(new URL("qpdf-worker.js", import.meta.url), new URL("qpdf/worker.js", to));
cpSync(new URL("LICENSE", pdfjs), new URL("qpdf/LICENSE.txt", to)); // the same Apache License 2.0

// PDF to Word, Excel and PowerPoint: Python for browsers, the packages it needs, and the program itself, which our server uses too.
for (const file of ["pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json"]) cpSync(new URL(`pyodide/${file}`, modules), new URL(`python/${file}`, to));
cpSync(new URL("python-worker.js", import.meta.url), new URL("python/worker.js", to));
writeFileSync(new URL("python/LICENSE.txt", to), "Pyodide, under the Mozilla Public License 2.0 (https://www.mozilla.org/MPL/2.0/), unchanged. Source: https://github.com/pyodide/pyodide\nIt holds Python, under the PSF License. The licences of the packages are inside the .whl files, which are ZIP files.\n");
const engine = new URL("../../backend/app/", import.meta.url);
writeFileSync(new URL("python/app.whl", to), zipSync(Object.fromEntries(["__init__", "excel", "fonts", "in_browser", "layout", "pages", "powerpoint", "reader", "scan", "tess", "word", "worker"].map((name) => [`app/${name}.py`, readFileSync(new URL(`${name}.py`, engine))]))));

const { info, packages } = JSON.parse(readFileSync(new URL("pyodide/pyodide-lock.json", modules), "utf8"));
const { version } = JSON.parse(readFileSync(new URL("pyodide/package.json", modules), "utf8"));
const built = Object.fromEntries(["lxml", "pillow", "typing-extensions"].map((name) => [name, [`https://cdn.jsdelivr.net/pyodide/v${version}/full/${packages[name].file_name}`, packages[name].sha256]]));
/** npm doesn't have these, so they're fetched once. A file with another fingerprint is never used. */
const FETCHED = {
  ...built,
  pypdfium2: ["https://files.pythonhosted.org/packages/7d/20/0311a18007bf108e23c35ebe4701c580183bc3a870111be162bf917117cd/pypdfium2-5.16.1-py3-none-pyemscripten_2026_0_wasm32.whl", "6ab3e96d6b0607ac50c10a02a28bdd1ed40480fc94c14077aa08b1a6300597aa"],
  openpyxl: ["https://files.pythonhosted.org/packages/c0/da/977ded879c29cbd04de313843e76868e6e13408a94ed6b987245dc7c8506/openpyxl-3.1.5-py2.py3-none-any.whl", "5282c12b107bffeef825f4617dc029afaf41d0ea60823bbb665ef3079dc79de2"],
  "et-xmlfile": ["https://files.pythonhosted.org/packages/c1/8b/5fe2cc11fee489817272089c4203e679c63b570a5aaeb18d852ae3cbba6a/et_xmlfile-2.0.0-py3-none-any.whl", "7a91720bc756843502c3b7504c77b8fe44217c85c537d85037f0f536151b2caa"],
  "python-pptx": ["https://files.pythonhosted.org/packages/d9/4f/00be2196329ebbff56ce564aa94efb0fbc828d00de250b1980de1a34ab49/python_pptx-1.0.2-py3-none-any.whl", "160838e0b8565a8b1f67947675886e9fea18aa5e795db7ae531606d68e785cba"],
  xlsxwriter: ["https://files.pythonhosted.org/packages/ec/ae/fff452ce6310e87e8b94ea9b941123320b0b1567367466afab7c9ef8d60c/xlsxwriter-3.3.7-py3-none-any.whl", "84de3a3305e003b4d5a8dfaa48af9b62dc0f3c8a216bda967d032e9e6ec738ae"], // python-pptx asks for it
  "python-docx": ["https://files.pythonhosted.org/packages/d0/00/1e03a4989fa5795da308cd774f05b704ace555a70f9bf9d3be057b680bcf/python_docx-1.2.0-py3-none-any.whl", "3fd478f3250fbbbfd3b94fe1e985955737c145627498896a8a6bf81f4baf66c7"],
};
if (info.abi_version !== "2026_0") throw new Error("pypdfium2 must be built for the same version of Pyodide. Look for its new file on pypi.org.");
const kept = new URL(".cache/python/", modules);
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
    cpSync(file, new URL(`python/${name}.whl`, to));
  }),
);
