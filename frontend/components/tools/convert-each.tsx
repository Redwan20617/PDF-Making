import { baseName } from "@/lib/format";
import type { WorkOptions } from "@/lib/pdf/document";
import { explain, PdfError } from "@/lib/pdf/error";
import type { Item } from "./file-list";
import type { Output } from "./job";

export type Failed = { name: string; reason: string };

/** Converts files one after another. `ending` comes after the name, such as ".pdf". One that fails doesn't stop the others, but fails the work if it's the only one. */
export async function convertEach<Info>(items: Item<Info>[], { signal, onProgress }: Required<WorkOptions>, ending: string, convert: (file: File, options: Required<WorkOptions>, info: Info) => Promise<Omit<Output, "name">>) {
  const outputs: Output[] = [];
  const failed: Failed[] = [];
  for (const [step, { file, info }] of items.entries()) {
    try {
      const made = await convert(
        file,
        { signal, onProgress: (progress) => onProgress(items.length === 1 ? progress : { step, steps: items.length, label: `File ${step + 1} of ${items.length}. ${progress.label}` }) },
        info!,
      );
      outputs.push({ ...made, name: freeName(baseName(file.name), ending, outputs) });
    } catch (error) {
      if (signal.aborted) throw error;
      failed.push({ name: file.name, reason: explain(error, "This file couldn't be converted.") });
    }
  }
  if (!outputs.length) throw new PdfError(failed[0].reason);
  return { outputs, failed };
}

/** Two files can have the same name with different endings. */
function freeName(name: string, ending: string, taken: Output[]) {
  let free = `${name}${ending}`;
  for (let number = 2; taken.some((output) => output.name === free); number++) free = `${name} (${number})${ending}`;
  return free;
}

export const NotConverted = ({ files }: { files: Failed[] }) =>
  files.map(({ name, reason }, index) => (
    <p key={index} className="break-words">
      <strong className="font-medium">{name}</strong> wasn&apos;t converted. {reason}
    </p>
  ));
