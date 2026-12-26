"use client";
import { ScanText } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { baseName, plural } from "@/lib/format";
import { handOff } from "@/lib/handoff";
import { formatRanges, namePages } from "@/lib/pages";
import { PdfError } from "@/lib/pdf/error";
import type { TextRead } from "@/lib/pdf/to-text";
import { Comparison } from "./comparison";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob } from "./job";
import { PageGrid, PagesField, usePageChoice } from "./page-grid";
import { CopyText, wholeText } from "./read-text";
import { FileBar, SinglePdf, type OnePdf } from "./single-pdf";

export const PdfToTextTool = () => <SinglePdf>{(pdf) => <ToText pdf={pdf} />}</SinglePdf>;

function ToText({ pdf }: { pdf: OnePdf }) {
  const { file, info, thumbnails } = pdf;
  const runner = useJob();
  const choice = usePageChoice(info.pages, formatRanges(Array(info.pages).keys()));
  const [made, setMade] = useState<TextRead>();
  const { pages } = choice;

  const convert = () =>
    runner.run(async (options) => {
      setMade(undefined);
      const made = await (await import("@/lib/pdf/to-text")).pdfToText(file, pages, options);
      setMade(made);
      if (!made.read.length) throw new PdfError(`There's no text to copy ${pages.length === 1 ? "on this page. It's a picture, such as a scan or a photo, or it's blank" : "on these pages. They're pictures, such as a scan or photos, or they're blank"}.`);
      return {
        outputs: [{ name: `${baseName(file.name)}.txt`, blob: new Blob([wholeText(made)], { type: "text/plain" }), detail: plural(made.read.length, "page") }],
        note: (made.empty.length > 0 || made.wrong.length > 0) && <Missing file={file} made={made} />,
      };
    });

  const view = (
    <JobView runner={runner} title="Your text is ready" backLabel="Change pages" onStartOver={pdf.close}>
      {made && made.read.length > 0 && (
        <>
          <Comparison title="Check the text" after={file} pages={info.pages} start={made.read[0] - 1} alt="your PDF" beside={(page) => <PageText made={made} page={page + 1} />} />
          <div className="flex justify-end">
            <CopyText made={made} />
          </div>
        </>
      )}
    </JobView>
  );
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;

  return (
    <Panel>
      <FileBar pdf={pdf} />
      {info.pages > 1 && (
        <>
          <PagesField label="Pages" hint="Type page numbers, or select pages below." choice={choice} />
          <PageGrid count={info.pages} thumbnails={thumbnails} onToggle={choice.toggle} look={(page) => ({ tone: choice.has(page) ? "brand" : "plain" })} />
        </>
      )}
      {view}
      {runner.job.state === "failed" && made && <ReadScan file={file} />}
      <ActionBar>
        <p className="text-sm text-muted sm:self-center" aria-live="polite">
          {pages.length ? `Copies the text of ${plural(pages.length, "page")}.` : "No pages selected."}
        </p>
        <Button size="lg" onClick={convert} disabled={!pages.length}>
          Get text
        </Button>
      </ActionBar>
    </Panel>
  );
}

function PageText({ made: { read, texts, empty }, page }: { made: TextRead; page: number }) {
  const place = read.indexOf(page);
  return place >= 0 ? texts[place] : <span className="text-muted">{empty.includes(page) ? "There's no text on this page. It's a picture, or it's blank." : "This page wasn't chosen."}</span>;
}

const named = (pages: number[]) => namePages(pages.map((page) => page - 1)).replace("p", "P");

/** Why some of the words aren't there, or aren't right. */
const Missing = ({ file, made: { empty, wrong } }: { file: File; made: TextRead }) => (
  <div className="grid justify-items-start gap-3 text-left">
    {wrong.length > 0 && (
      <p>
        {named(wrong)} {wrong.length === 1 ? "stores" : "store"} other letters than {wrong.length === 1 ? "it shows" : "they show"}, as old Bangla fonts do. The text we got there is wrong.
      </p>
    )}
    {empty.length > 0 && (
      <p>
        {named(empty)} {empty.length === 1 ? "has" : "have"} no text to copy. {empty.length === 1 ? "It's a picture, such as a scan, or it's" : "They're pictures, such as scans, or they're"} blank.
      </p>
    )}
    <ReadScan file={file} />
  </div>
);

/** OCR reads how a page looks. It needs our server, which not every copy of the site has. */
const ReadScan = ({ file }: { file: File }) =>
  process.env.SERVER_TOOLS ? (
    <Link href="/tools/ocr-pdf" onClick={() => handOff([file])} className={`${buttonClass({ variant: "secondary" })} justify-self-start`}>
      <ScanText className="size-4" aria-hidden />
      Read it with OCR PDF
    </Link>
  ) : null;
