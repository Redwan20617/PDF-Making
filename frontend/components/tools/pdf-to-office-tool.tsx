"use client";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/field";
import { formatBytes, plural } from "@/lib/format";
import { LIMITS, SERVER } from "@/lib/limits";
import { isBijoy, pdfToOffice, type MadeWord, type ToOfficeOptions, type ToOfficeTool } from "@/lib/office";
import { formatRanges } from "@/lib/pages";
import type { PdfInfo } from "@/lib/pdf/document";
import { PdfError } from "@/lib/pdf/error";
import { Comparison } from "./comparison";
import { convertEach, NotConverted, type Failed } from "./convert-each";
import { FileList, useFileList, type Kind } from "./file-list";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob } from "./job";
import { openLater, pageChoice, PageGrid, PagesField } from "./page-grid";

const TYPES: Record<ToOfficeTool, { name: string; ending: string; unit: string }> = {
  "pdf-to-word": { name: "Word", ending: "docx", unit: "page" },
  "pdf-to-excel": { name: "Excel", ending: "xlsx", unit: "page" },
  "pdf-to-powerpoint": { name: "PowerPoint", ending: "pptx", unit: "slide" },
};
const MOST = SERVER.convertPages;

const pdfs = (most: number, place?: string): Kind<PdfInfo> => ({
  name: "PDFs",
  accept: ".pdf,application/pdf",
  matches: (file) => file.type === "application/pdf" || /\.pdf$/i.test(file.name),
  max: SERVER.officeFiles,
  place,
  unordered: true,
  async read(file) {
    if (file.size > most) throw new PdfError(`This file is larger than ${formatBytes(most)}, the most this tool can handle.`);
    return (await import("@/lib/pdf/document")).inspectPdf(file);
  },
  picture: async (file) => (await import("@/lib/pdf/preview")).drawFirstPage(file),
});
const HERE = pdfs(LIMITS.totalBytes);
const THERE = pdfs(SERVER.uploadBytes, "They're uploaded to our server when you press Convert, and deleted as soon as you have the result.");

type Made = MadeWord & { preview?: number; name: string; drawing?: Blob };

export function PdfToOfficeTool({ tool }: { tool: ToOfficeTool }) {
  const { name, ending, unit } = TYPES[tool];
  const list = useFileList(tool === "pdf-to-word" ? HERE : THERE);
  const runner = useJob();
  const [options, setOptions] = useState<SheetOptions>({ text: false, sheets: "one" });
  const [typed, setTyped] = useState<Record<number, string>>({});
  const [made, setMade] = useState<Made>();
  const { items, broken, ready } = list;

  // Pages can be chosen when there's one file. Several files are converted whole.
  const one = items.length === 1 ? items[0] : undefined;
  const count = one?.info?.pages ?? 0;
  const choice = pageChoice(count, (one && typed[one.id]) ?? (count === 1 ? "1" : `1-${Math.min(count, MOST)}`), (text) => one && setTyped({ ...typed, [one.id]: text }));
  const pages = [...choice.pages].sort((a, b) => a - b);
  const thumbnails = useMemo(() => one && openLater(one.file), [one?.file]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => thumbnails?.close(), [thumbnails]);

  const convert = () =>
    runner.run(async (work) => {
      const results: Made[] = [];
      setMade(undefined);
      const { outputs, failed } = await convertEach(items, work, ending, async (file, work, info) => {
        if (!one && info.pages > MOST) throw new PdfError(`It has more than ${MOST} pages. Convert it by itself, and choose up to ${MOST} pages at a time.`);
        const wanted = one ? formatRanges(pages).replaceAll(" ", "") : "";
        const { blob, ...result } = tool === "pdf-to-word" ? await (await import("@/lib/pdf/to-word")).pdfToWord(file, wanted, work) : await pdfToOffice(tool, file, { ...options, pages: wanted }, !!one, work);
        results.push({ ...result, name: file.name });
        const from = plural(result.pages, unit);
        return { blob, detail: result.tables === undefined ? from : `${plural(result.tables, "table")} from ${from}` };
      });
      if (one) setMade(results[0]);
      return { outputs, note: <Notes tool={tool} results={results} failed={failed} /> };
    }, `${tool}.zip`);

  const view = (
    <JobView
      runner={runner}
      title={items.length === 1 ? `Your ${name} file is ready` : `Your ${name} files are ready`}
      backLabel={tool === "pdf-to-excel" ? "Change files or options" : one ? "Change file or pages" : "Change files"}
      onStartOver={() => {
        list.clear();
        runner.reset();
      }}
    >
      {made?.drawing &&
        one &&
        (tool === "pdf-to-excel" ? (
          <Comparison title="How the sheet looks when printed" after={made.drawing} pages={made.preview!} alt="the Excel file" />
        ) : (
          <Comparison title="Compare it with your PDF" before={one.file} after={made.drawing} pages={Math.min(made.preview!, pages.length)} match={(page) => pages[page]} name={name} alt={`the ${name} file`} />
        ))}
    </JobView>
  );
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;

  const tooMany = pages.length > MOST;
  const content = (
    <FileList list={list} describe={({ pages }) => plural(pages, "page")}>
      {tool === "pdf-to-excel" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <ExcelOptions options={options} onChange={setOptions} />
        </div>
      )}
      {one?.info && count > 1 && (
        <>
          <PagesField label="Pages" hint={count > MOST ? `Up to ${MOST} at a time. Type page numbers, or select pages below.` : "Type page numbers, or select pages below."} choice={choice} />
          <PageGrid count={count} thumbnails={thumbnails} onToggle={choice.toggle} look={(page) => ({ tone: choice.has(page) ? "brand" : "plain" })} />
        </>
      )}
      {items.length > 1 && <p className="text-sm text-muted">All pages are converted. To choose pages, convert one PDF at a time.</p>}
      {view}
      <ActionBar>
        <p className="text-sm text-muted sm:self-center" aria-live="polite">
          {tooMany ? `Choose up to ${MOST} pages at a time.` : one?.info && !pages.length ? "No pages selected." : tool === "pdf-to-word" ? `The work happens on your device. ${one ? "Your PDF isn't" : "Your PDFs aren't"} uploaded.` : `Uploads ${one ? "your PDF" : "your PDFs"} to our server, then deletes ${one ? "it" : "them"}.`}
        </p>
        <Button size="lg" onClick={convert} disabled={!ready || (!!one && !pages.length) || tooMany}>
          {!ready && !broken ? "Reading files" : one ? `Convert to ${name}` : `Convert ${items.length} files to ${name}`}
        </Button>
      </ActionBar>
    </FileList>
  );
  return items.length ? <Panel>{content}</Panel> : content;
}

type SheetOptions = Omit<ToOfficeOptions, "pages">;
export function ExcelOptions({ options, onChange }: { options: SheetOptions; onChange: (options: SheetOptions) => void }) {
  return (
    <>
      <Select
        label="What to take"
        hint={options.text ? "Everything that's written on the pages, in order." : "Text outside tables is left out."}
        value={String(options.text)}
        onChange={(event) => onChange({ ...options, text: event.target.value === "true" })}
      >
        <option value="false">Only the tables</option>
        <option value="true">Tables and text</option>
      </Select>
      <Select
        label="Sheets"
        hint={options.sheets === "one" ? "Tables from all pages under each other." : "Sheets are named after the pages."}
        value={options.sheets}
        onChange={(event) => onChange({ ...options, sheets: event.target.value as "one" | "pages" })}
      >
        <option value="one">Everything on one sheet</option>
        <option value="pages">A sheet for each page</option>
      </Select>
    </>
  );
}

/** Everything the visitor should check, because it couldn't be carried over as it was. */
function Notes({ tool, results, failed }: { tool: ToOfficeTool; results: Made[]; failed: Failed[] }) {
  const list = (pages: number[]) => `${pages.length === 1 ? "Page" : "Pages"} ${formatRanges(pages.map((page) => page - 1))}`;
  const notes = results.map(({ name, pages, pictures, recognized, fonts, preview }) => ({
    name,
    texts: [
      pictures.length > 0 && `${list(pictures)} ${pictures.length === 1 ? "is a picture" : "are pictures"}, such as a scan, so the words there can't be edited.`,
      recognized.length > 0 && `${list(recognized)} ${recognized.length === 1 ? "is a scan" : "are scans"}. We used the text that a scanner stored in the file, so check it for reading mistakes.`,
      fonts.some(isBijoy) && `${fonts.filter(isBijoy).join(", ")} is an old kind of Bangla font. The text reads right on a computer that has this font. Elsewhere it shows the wrong letters. Bangla OCR can give you the text as Unicode.`,
      !fonts.every(isBijoy) && `The PDF uses ${fonts.filter((font) => !isBijoy(font)).join(", ")}, which most computers don't have. We used similar fonts.`,
      preview === 0 && "The new file is too large for us to draw, so there's no preview. Open it and look through the pages.",
    ].filter(Boolean),
  }));
  return (
    <div className="grid gap-2 text-left">
      <NotConverted files={failed} />
      {notes.map(
        ({ name, texts }, index) =>
          texts.length > 0 && (
            <p key={index} className="break-words">
              {notes.length + failed.length > 1 && <strong className="font-medium">{name}: </strong>}
              {texts.join(" ")}
            </p>
          ),
      )}
      <p>Look through the result before you use it. A PDF doesn&apos;t say how it was made, so some of the layout is worked out.</p>
    </div>
  );
}
