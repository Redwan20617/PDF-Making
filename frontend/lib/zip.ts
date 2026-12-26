import { zipSync } from "fflate";

/** Packs files without compressing them: PDFs and pictures are already compressed. */
export async function zip(files: { name: string; blob: Blob }[]) {
  const entries: Record<string, Uint8Array> = {};
  for (const { name, blob } of files) entries[name] = new Uint8Array(await blob.arrayBuffer());
  return new Blob([zipSync(entries, { level: 0 }) as Uint8Array<ArrayBuffer>], { type: "application/zip" });
}
