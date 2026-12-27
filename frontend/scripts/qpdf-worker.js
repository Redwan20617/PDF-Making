// Runs qpdf beside the page, so that the page stays usable and the work can be stopped. Copied to public/qpdf/ by copy-assets.mjs.
let said = [];
console.log = console.error = (text) => said.push(text); // where qpdf writes its messages
importScripts("qpdf.js");

async function run(bytes, ...options) {
  const qpdf = await Module({ locateFile: () => "qpdf.wasm", noInitialRun: true }); // it can run only once
  qpdf.FS.writeFile("/in.pdf", bytes);
  said = [];
  const code = qpdf.callMain(options);
  if (code !== 0 && code !== 3) throw new Error(said.join("\n")); // 3 means it worked, with remarks
  return qpdf;
}

onmessage = async ({ data }) => {
  try {
    const bytes = (await run(data.bytes, ...data.options, "/in.pdf", "/out.pdf")).FS.readFile("/out.pdf");
    if (data.check) await run(bytes, data.check, "/in.pdf");
    postMessage({ bytes }, [bytes.buffer]);
  } catch (error) {
    postMessage({ error: String(error) });
  }
};
