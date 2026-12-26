"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/field";
import { baseName, formatBytes, plural } from "@/lib/format";
import { SERVER } from "@/lib/limits";
import { isBijoy, officeToPdf, type OfficeTool } from "@/lib/office";
import { explain, PdfError } from "@/lib/pdf/error";
import { FileList, useFileList, type Kind } from "./file-list";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob, type Output } from "./job";

const TYPES: Record<OfficeTool, { name: string; endings: string[] }> = {
  "word-to-pdf": { name: "Word", endings: ["docx", "doc"] },
  "excel-to-pdf": { name: "Excel", endings: ["xlsx", "xls"] },
  "powerpoint-to-pdf": { name: "PowerPoint", endings: ["pptx", "ppt"] },
};
const ending = (file: File) => file.name.split(".").pop()!.toLowerCase();

const kindOf = ({ name, endings }: (typeof TYPES)[OfficeTool]): Kind<{ type: string }> => ({
  name: `${name} files (${endings.join(", ").toUpperCase()})`,
  accept: endings.map((end) => `.${end}`).join(","),
  matches: (file) => endings.includes(ending(file)),
  max: SERVER.officeFiles,
  place: "They're uploaded to our server when you press Convert, and deleted as soon as you have the result.",
  unordered: true,
  async read(file) {
    if (file.size > SERVER.uploadBytes) throw new PdfError(`This file is larger than ${formatBytes(SERVER.uploadBytes)}, the most this tool can handle.`);
    const [first, second] = new Uint8Array(await file.slice(0, 2).arrayBuffer());
    if (!(first === 0x50 && second === 0x4b) && !(first === 0xd0 && second === 0xcf)) throw new PdfError(`This file is damaged, or isn't really ${name === "Excel" ? "an" : "a"} ${name} file.`);
    return { type: ending(file).toUpperCase() };
  },
});

export function OfficeToPdfTool({ tool }: { tool: OfficeTool }) {
  const [kind] = useState(() => kindOf(TYPES[tool]));
  const list = useFileList(kind);
  const runner = useJob();
  const [fit, setFit] = useState(false);
  const { items, broken, ready } = list;

  const convert = () =>
    runner.run(async ({ signal, onProgress }) => {
      const outputs: Output[] = [];
      const fonts = new Set<string>();
      const failed: { name: string; reason: string }[] = [];
      for (const [step, { file }] of items.entries()) {
        try {
          const { blob, pages, fonts: missing } = await officeToPdf(tool, file, fit, {
            signal,
            onProgress: (progress) => onProgress(items.length === 1 ? progress : { step, steps: items.length, label: `File ${step + 1} of ${items.length}. ${progress.label}` }),
          });
          missing.forEach((font) => fonts.add(font));
          outputs.push({ name: freeName(baseName(file.name), outputs), blob, detail: plural(pages, "page") });
        } catch (error) {
          if (signal.aborted) throw error;
          failed.push({ name: file.name, reason: explain(error, "This file couldn't be converted.") });
        }
      }
      if (!outputs.length) throw new PdfError(failed[0].reason);
      return { outputs, note: failed.length || fonts.size ? <Notes failed={failed} fonts={[...fonts]} /> : undefined };
    }, `${tool}.zip`);

  const view = (
    <JobView
      runner={runner}
      title={items.length === 1 ? "Your PDF is ready" : "Your PDFs are ready"}
      backLabel={tool === "excel-to-pdf" ? "Change files or layout" : "Change files"}
      onStartOver={() => {
        list.clear();
        runner.reset();
      }}
    />
  );
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;

  const content = (
    <FileList list={list} describe={({ type }) => type}>
      {tool === "excel-to-pdf" && (
        <Select label="Wide sheets" hint={fit ? "Small text can be hard to read on very wide sheets." : "Columns that don't fit go on extra pages, as when you print."} value={String(fit)} onChange={(event) => setFit(event.target.value === "true")}>
          <option value="false">Keep the page setup in the file</option>
          <option value="true">Shrink to fit all columns on the page</option>
        </Select>
      )}
      {view}
      <ActionBar>
        <p className="text-sm text-muted sm:self-center">Uploads {items.length === 1 ? "your file" : "your files"} to our server, then deletes {items.length === 1 ? "it" : "them"}.</p>
        <Button size="lg" onClick={convert} disabled={!ready}>
          {!ready && !broken ? "Checking files" : items.length === 1 ? "Convert to PDF" : `Convert ${items.length} files to PDF`}
        </Button>
      </ActionBar>
    </FileList>
  );
  return items.length ? <Panel>{content}</Panel> : content;
}

function Notes({ failed, fonts }: { failed: { name: string; reason: string }[]; fonts: string[] }) {
  const old = fonts.filter(isBijoy);
  const other = fonts.filter((font) => !isBijoy(font));
  return (
    <div className="grid gap-2 text-left">
      {failed.map(({ name, reason }, index) => (
        <p key={index} className="break-words">
          <strong className="font-medium">{name}</strong> wasn&apos;t converted. {reason}
        </p>
      ))}
      {old.length > 0 && (
        <p>
          Bangla text in {old.join(", ")} will show the wrong letters. That&apos;s an old kind of font that our server doesn&apos;t have. Convert the text to Unicode first, or save the file as PDF in Office.
        </p>
      )}
      {other.length > 0 && <p>Our server doesn&apos;t have {other.join(", ")}, so it used similar fonts. Check that lines and pages still break where you want them.</p>}
    </div>
  );
}

/** Two files can have the same name with different endings. */
function freeName(name: string, taken: Output[]) {
  let free = `${name}.pdf`;
  for (let number = 2; taken.some((output) => output.name === free); number++) free = `${name} (${number}).pdf`;
  return free;
}
