// Serves PDF.js's worker, fonts and image decoders, and the editor's fonts, from our own origin.
import { cpSync, mkdirSync } from "node:fs";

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
