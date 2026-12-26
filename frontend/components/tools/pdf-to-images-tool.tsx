"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/field";
import { baseName, plural } from "@/lib/format";
import { LIMITS } from "@/lib/limits";
import { formatRanges } from "@/lib/pages";
import type { ImageFormat } from "@/lib/pdf/to-images";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob } from "./job";
import { PageGrid, PagesField, usePageChoice } from "./page-grid";
import { FileBar, SinglePdf, type OnePdf } from "./single-pdf";

export const PdfToImagesTool = ({ format }: { format: ImageFormat }) => <SinglePdf>{(pdf) => <ToImages pdf={pdf} format={format} />}</SinglePdf>;

function ToImages({ pdf, format }: { pdf: OnePdf; format: ImageFormat }) {
  const { file, info, thumbnails } = pdf;
  const runner = useJob();
  const choice = usePageChoice(info.pages, formatRanges(Array.from({ length: Math.min(info.pages, LIMITS.imagePages) }, (_, page) => page)));
  const [dpi, setDpi] = useState(150);
  const { pages } = choice;
  const tooMany = pages.length > LIMITS.imagePages;

  const convert = () =>
    runner.run(async (options) => {
      const { pdfToImages } = await import("@/lib/pdf/to-images");
      const { images, reduced } = await pdfToImages(file, pages, format, dpi, options);
      const digits = String(info.pages).length;
      return {
        outputs: images.map(({ page, blob }) => ({ blob, name: `${baseName(file.name)}-page-${String(page + 1).padStart(digits, "0")}.${format}` })),
        note: reduced ? `${plural(reduced, "page")} ${reduced === 1 ? "is" : "are"} very large, so less detail was used.` : undefined,
      };
    }, `${baseName(file.name)}-${format}.zip`);

  const view = <JobView runner={runner} title={pages.length === 1 ? "Your image is ready" : "Your images are ready"} backLabel="Change pages or detail" onStartOver={pdf.close} />;
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;

  return (
    <Panel>
      <FileBar pdf={pdf} />
      <div className="grid gap-4 sm:grid-cols-2">
        <PagesField label="Pages" hint="Type page numbers, or select pages below." choice={choice} />
        <Select label="Detail" hint="More detail makes larger files." value={dpi} onChange={(event) => setDpi(Number(event.target.value))}>
          <option value={96}>Screen (96 dpi)</option>
          <option value={150}>Standard (150 dpi)</option>
          <option value={300}>Print (300 dpi)</option>
        </Select>
      </div>
      <PageGrid count={info.pages} thumbnails={thumbnails} onToggle={choice.toggle} look={(page) => ({ tone: choice.has(page) ? "brand" : "plain" })} />
      {view}
      <ActionBar>
        <p className="text-sm text-muted sm:self-center" aria-live="polite">
          {tooMany ? `Choose up to ${LIMITS.imagePages} pages at a time.` : pages.length ? `Makes ${plural(pages.length, `${format.toUpperCase()} image`)}.` : "No pages selected."}
        </p>
        <Button size="lg" onClick={convert} disabled={!pages.length || tooMany}>
          Convert to {format.toUpperCase()}
        </Button>
      </ActionBar>
    </Panel>
  );
}
