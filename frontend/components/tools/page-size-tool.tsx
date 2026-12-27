"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { baseName, plural } from "@/lib/format";
import { formatRanges, readNumber } from "@/lib/pages";
import type { PageSizeOptions } from "@/lib/pdf/page-size";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob } from "./job";
import { PagesField, usePageChoice } from "./page-grid";
import { FileBar, SinglePdf, type OnePdf } from "./single-pdf";
import { StampPreview } from "./stamp-preview";

export const PageSizeTool = () => <SinglePdf>{(pdf) => <PageSize pdf={pdf} />}</SinglePdf>;

const MM = 72 / 25.4; // points
const MOST = 5080; // mm. The PDF standard allows no more
/** Millimeters, the short side first. */
const SIZES: Record<string, { name: string; size: [number, number] }> = {
  a4: { name: "A4 (210 × 297 mm)", size: [210, 297] },
  a3: { name: "A3 (297 × 420 mm)", size: [297, 420] },
  a5: { name: "A5 (148 × 210 mm)", size: [148, 210] },
  letter: { name: "Letter (8.5 × 11 in)", size: [215.9, 279.4] },
  legal: { name: "Legal (8.5 × 14 in)", size: [215.9, 355.6] },
};
const WAYS: Record<PageSizeOptions["way"], string> = { same: "As each page is now", tall: "Portrait (tall)", wide: "Landscape (wide)" };

function PageSize({ pdf }: { pdf: OnePdf }) {
  const { file, info } = pdf;
  const runner = useJob();
  const choice = usePageChoice(info.pages, formatRanges(Array.from({ length: info.pages }, (_, page) => page)));
  const [paper, setPaper] = useState("a4");
  const [typed, setTyped] = useState(["", ""]);
  const [way, setWay] = useState<PageSizeOptions["way"]>("same");
  const [contents, setContents] = useState<PageSizeOptions["contents"]>("fit");
  const [now, setNow] = useState<[number, number][]>();
  useEffect(() => {
    let current = true;
    void import("@/lib/pdf/crop").then(({ pageSizes }) => pageSizes(file)).then((all) => current && setNow(all), () => {});
    return () => {
      current = false;
    };
  }, [file]);

  const pages = [...choice.pages].sort((a, b) => a - b);
  const custom = paper === "custom";
  const [width, height] = custom ? typed.map(readNumber) : SIZES[paper].size;
  const errors = typed.map((text) => (text.trim() && !(readNumber(text) >= 10 && readNumber(text) <= MOST) ? `Enter a number from 10 to ${MOST}.` : undefined));
  const ready = pages.length > 0 && [width, height].every((side) => side >= 10 && side <= MOST);
  const options: Omit<PageSizeOptions, "pages"> = {
    size: [Math.min(width, height) * MM, Math.max(width, height) * MM],
    way: custom ? (width > height ? "wide" : "tall") : way, // typed sides are meant as they're typed
    contents,
  };
  const mm = (points: number) => Math.round(points / MM);

  const save = () =>
    runner.run(async (work) => {
      const { resizePages } = await import("@/lib/pdf/page-size");
      const { blob, pages: count } = await resizePages(file, { pages, ...options }, work);
      return { outputs: [{ name: `${baseName(file.name)}-resized.pdf`, blob, detail: plural(count, "page") }] };
    });

  const view = <JobView runner={runner} title="Your resized PDF is ready" backLabel="Change the size" onStartOver={pdf.close} />;
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;

  const first = now?.[pages[0]];
  return (
    <Panel>
      <FileBar pdf={pdf} />
      <div className="grid gap-6 md:grid-cols-[1fr_18rem]">
        <div className="grid content-start gap-4 sm:grid-cols-2">
          <Select label="New size" value={paper} onChange={(event) => setPaper(event.target.value)}>
            {Object.entries(SIZES).map(([key, { name }]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
            <option value="custom">Your own size</option>
          </Select>
          {custom ? (
            <div className="grid grid-cols-2 gap-4">
              {["Width (mm)", "Height (mm)"].map((label, i) => (
                <Input key={label} label={label} inputMode="decimal" value={typed[i]} error={errors[i]} onChange={(event) => setTyped(typed.with(i, event.target.value))} autoComplete="off" />
              ))}
            </div>
          ) : (
            <Select label="Direction" value={way} onChange={(event) => setWay(event.target.value as typeof way)}>
              {Object.entries(WAYS).map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </Select>
          )}
          <Select
            label="What's on the page"
            hint={contents === "fit" ? "Nothing is cut off or stretched. If the shape differs, some edges stay white." : "Good for adding white margins. What doesn't fit on a smaller page is cut off."}
            value={contents}
            onChange={(event) => setContents(event.target.value as typeof contents)}
          >
            <option value="fit">Grows or shrinks to fit</option>
            <option value="keep">Keeps its size</option>
          </Select>
          <PagesField label="Pages to change" hint="The others stay as they are." choice={choice} />
        </div>
        {ready ? (
          <StampPreview file={file} page={pages[0]} version={JSON.stringify(options)} stamp={async (onePage) => (await import("@/lib/pdf/page-size")).resizePages(onePage, { pages: [0], ...options })} />
        ) : (
          <p className="text-sm text-muted">{pages.length ? "Type the width and height to see a preview." : "Choose at least one page."}</p>
        )}
      </div>
      {view}
      <ActionBar>
        <p className="text-sm text-muted sm:self-center">{first ? `Page ${pages[0] + 1} is ${mm(first[0])} × ${mm(first[1])} mm now.` : ""}</p>
        <Button size="lg" onClick={save} disabled={!ready}>
          Change size
        </Button>
      </ActionBar>
    </Panel>
  );
}
