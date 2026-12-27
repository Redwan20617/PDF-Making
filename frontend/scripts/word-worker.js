// Runs Python beside the page, with the same program for PDF to Word that our server has. Copied to public/word/ by copy-assets.mjs.
import { loadPyodide } from "./pyodide.mjs";

const PACKAGES = ["pypdfium2.whl", "lxml.whl", "pillow.whl", "python-docx.whl", "typing-extensions.whl", "app.whl"];
/** backend/app/fonts.py measures text with the fonts on our server. These are as wide, letter by letter. */
const FONTS = { Arimo: "LiberationSans", Tinos: "LiberationSerif", Cousine: "LiberationMono", Carlito: "Carlito" };
const STYLES = { "400Regular": "Regular", "700Bold": "Bold", "400Regular_Italic": "Italic", "700Bold_Italic": "BoldItalic" };

async function start() {
  const load = async (name) => {
    const answer = await fetch(name);
    if (!answer.ok) throw new Error(`${name}: ${answer.status}`);
    return answer.arrayBuffer();
  };
  const [python, ...packages] = await Promise.all([loadPyodide({ stdout: (line) => line.startsWith("{") && postMessage({ progress: JSON.parse(line) }) }), ...PACKAGES.map(load)]);
  for (const bytes of packages) python.unpackArchive(bytes, "wheel");
  python.FS.mkdirTree("/usr/share/fonts");
  for (const [font, name] of Object.entries(FONTS))
    for (const [from, style] of Object.entries(STYLES)) python.FS.createLazyFile("/usr/share/fonts", `${name}-${style}.ttf`, new URL(`../fonts/${font}_${from}.ttf`, import.meta.url).href, true, false); // fetched when it's opened
  return { FS: python.FS, toWord: python.pyimport("app.in_browser").to_word };
}
const ready = start();

onmessage = async ({ data: { file, pages } }) => {
  try {
    const { FS, toWord } = await ready.catch(() => Promise.reject(new Error("start")));
    FS.writeFile("/in.pdf", new Uint8Array(await file.arrayBuffer()));
    const result = JSON.parse(toWord("/in.pdf", "/out.docx", pages));
    postMessage(result.error ? result : { result, bytes: FS.readFile("/out.docx") });
  } catch (error) {
    postMessage({ error: error.message === "start" ? "start" : "failed" });
  }
};
