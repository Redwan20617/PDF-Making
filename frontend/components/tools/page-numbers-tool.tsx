"use client";
import "@fontsource/noto-sans-bengali/bengali-600.css";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { digits, LOCALE } from "@/lib/bangla";
import { baseName, plural } from "@/lib/format";
import { formatRanges, readNumber } from "@/lib/pages";
import type { NumberOptions } from "@/lib/pdf/stamp";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob } from "./job";
import { PagesField, usePageChoice } from "./page-grid";
import { FileBar, SinglePdf, type OnePdf } from "./single-pdf";
import { StampPreview } from "./stamp-preview";

export const PageNumbersTool = () => <SinglePdf>{(pdf) => <PageNumbers pdf={pdf} />}</SinglePdf>;

const STYLES: Record<NumberOptions["language"], Record<NumberOptions["style"], string>> = {
  en: { plain: "1", total: "1 / 10", page: "Page 1", pageTotal: "Page 1 of 10" },
  bn: { plain: "১", total: "১ / ১০", page: "পৃষ্ঠা ১", pageTotal: "পৃষ্ঠা ১ / ১০" },
};
const PLACES = { "bottom-center": "Bottom center", "bottom-right": "Bottom right", "bottom-left": "Bottom left", "top-center": "Top center", "top-right": "Top right", "top-left": "Top left" };

function PageNumbers({ pdf }: { pdf: OnePdf }) {
  const { file, info } = pdf;
  const runner = useJob();
  const choice = usePageChoice(info.pages, formatRanges(Array.from({ length: info.pages }, (_, page) => page)));
  const [language, setLanguage] = useState<NumberOptions["language"]>(LOCALE ?? "en");
  const [style, setStyle] = useState<NumberOptions["style"]>("plain");
  const [place, setPlace] = useState<NumberOptions["place"]>("bottom-center");
  const [size, setSize] = useState(11);
  const [first, setFirst] = useState(digits(1));

  const pages = [...choice.pages].sort((a, b) => a - b);
  const start = readNumber(first);
  const badStart = !Number.isInteger(start) || start < 0 || start > 99999;
  const options = { start, style, language, place, size };

  const save = () =>
    runner.run(async (work) => {
      const { addPageNumbers } = await import("@/lib/pdf/stamp");
      const result = await addPageNumbers(file, { pages, ...options }, work);
      return { outputs: [{ name: `${baseName(file.name)}-numbered.pdf`, blob: result.blob, detail: plural(result.pages, "page") }] };
    });

  const view = <JobView runner={runner} title="Your numbered PDF is ready" backLabel="Change the numbers" onStartOver={pdf.close} />;
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;

  const ready = !badStart && pages.length > 0;
  return (
    <Panel>
      <FileBar pdf={pdf} />
      <div className="grid gap-6 md:grid-cols-[1fr_18rem]">
        <div className="grid content-start gap-4 sm:grid-cols-2">
          <Select label="Language" value={language} onChange={(event) => setLanguage(event.target.value as typeof language)}>
            <option value="en">English (1, 2, 3)</option>
            <option value="bn">বাংলা (১, ২, ৩)</option>
          </Select>
          <Select label="Style" value={style} onChange={(event) => setStyle(event.target.value as typeof style)}>
            {Object.entries(STYLES[language]).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
          <Select label="Position" value={place} onChange={(event) => setPlace(event.target.value as typeof place)}>
            {Object.entries(PLACES).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
          <Select label="Text size" value={size} onChange={(event) => setSize(Number(event.target.value))}>
            <option value={9}>Small</option>
            <option value={11}>Medium</option>
            <option value={14}>Large</option>
          </Select>
          <PagesField label="Pages to number" hint="To skip a cover, start at page 2." choice={choice} />
          <Input label="First number" inputMode="numeric" value={first} onChange={(event) => setFirst(event.target.value)} error={badStart ? "Enter a whole number from 0 to 99999." : undefined} autoComplete="off" />
        </div>
        {ready ? (
          <StampPreview
            file={file}
            page={pages[0]}
            version={JSON.stringify([options, pages.length])}
            stamp={async (onePage) => (await import("@/lib/pdf/stamp")).addPageNumbers(onePage, { pages: [0], total: start + pages.length - 1, ...options })}
          />
        ) : (
          <p className="text-sm text-muted">Choose the pages and the first number to see a preview.</p>
        )}
      </div>
      {view}
      <ActionBar>
        <p className="text-sm text-muted sm:self-center">{ready ? `${plural(pages.length, "page")} will be numbered ${start} to ${start + pages.length - 1}.` : "Nothing to number yet."}</p>
        <Button size="lg" onClick={save} disabled={!ready}>
          Add page numbers
        </Button>
      </ActionBar>
    </Panel>
  );
}
