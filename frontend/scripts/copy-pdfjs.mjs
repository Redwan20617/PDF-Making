// Serves PDF.js's worker, fonts and image decoders from our own origin.
import { cpSync } from "node:fs";

const from = new URL("../node_modules/pdfjs-dist/", import.meta.url);
const to = new URL("../public/pdfjs/", import.meta.url);
for (const dir of ["wasm", "cmaps", "standard_fonts", "iccs"]) {
  cpSync(new URL(dir, from), new URL(dir, to), { recursive: true });
}
cpSync(new URL("build/pdf.worker.min.mjs", from), new URL("pdf.worker.min.mjs", to));
