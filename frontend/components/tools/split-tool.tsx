"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { digits } from "@/lib/bangla";
import { baseName, formatBytes, plural } from "@/lib/format";
import { LIMITS } from "@/lib/limits";
import { chunk, formatRanges, parseRanges, readNumber } from "@/lib/pages";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob } from "./job";
import { LEFTOVERS, LossNotice } from "./loss-notice";
import { PageGrid } from "./page-grid";
import { FileBar, SinglePdf, type OnePdf } from "./single-pdf";

type Mode = "ranges" | "every" | "size";
const MB = 1024 ** 2;

/** Turns what was typed into groups of pages, or a reason why it can't. Size has no groups: they depend on what fits. */
function plan(mode: Mode, text: string, pages: number, bytes: number): { groups?: number[][]; maxBytes?: number; error?: string } {
  if (!text.trim()) return {};
  if (mode === "ranges") {
    const { groups, error } = parseRanges(text, pages);
    if (error) return { error };
    const unique = [...new Map(groups.map((group) => [formatRanges(group), group])).values()];
    return unique.length > LIMITS.splitFiles ? { error: `That makes ${unique.length} files. The limit is ${LIMITS.splitFiles}.` } : { groups: unique };
  }
  const number = readNumber(text);
  if (mode === "size") {
    if (!(number > 0)) return { error: "Enter a size in MB, such as 5 or 0.5." };
    return number * MB >= bytes ? { error: `This PDF is only ${formatBytes(bytes)}. Enter a smaller size.` } : { maxBytes: number * MB };
  }
  if (!Number.isInteger(number) || number < 1 || number >= pages) return { error: `Enter a whole number from 1 to ${pages - 1}.` };
  const groups = chunk(pages, number);
  return groups.length > LIMITS.splitFiles ? { error: `That makes ${groups.length} files. The limit is ${LIMITS.splitFiles}.` } : { groups };
}

const FIELDS: Record<Mode, { label: string; hint: string; start: string }> = {
  ranges: { label: "Page ranges", hint: "Each range becomes its own PDF.", start: "" },
  every: { label: "Pages in each file", hint: "1 saves every page as its own PDF.", start: digits(1) },
  size: { label: "Largest file size in MB", hint: "Each file gets as many pages as fit.", start: digits(5) },
};

export const SplitTool = () => <SinglePdf>{(pdf) => <Split pdf={pdf} />}</SinglePdf>;

function Split({ pdf }: { pdf: OnePdf }) {
  const { file, info, thumbnails } = pdf;
  const runner = useJob();
  const [mode, setMode] = useState<Mode>("ranges");
  const [text, setText] = useState("");
  const { groups, maxBytes, error } = plan(mode, text, info.pages, file.size);

  const split = () =>
    runner.run(async (options) => {
      const { splitPdf, splitBySize } = await import("@/lib/pdf/arrange");
      const files = maxBytes ? await splitBySize(file, maxBytes, options) : await splitPdf(file, groups!, options);
      const width = String(info.pages).length;
      const over = maxBytes ? files.filter(({ blob }) => blob.size > maxBytes).length : 0;
      return {
        outputs: files.map(({ blob, pages, from }) => {
          const range = [from[0], from.at(-1)!].map((page) => String(page + 1).padStart(width, "0"));
          return { blob, name: `${baseName(file.name)}-${pages === 1 ? `page-${range[0]}` : `pages-${range.join("-")}`}.pdf`, detail: plural(pages, "page") };
        }),
        note: [
          over > 0 && `${plural(over, "file")} ${over === 1 ? "is" : "are"} larger than you asked for, because a single page is bigger than that.`,
          files.some(({ leftovers }) => leftovers) && LEFTOVERS,
        ]
          .filter(Boolean)
          .join(" "),
      };
    }, `${baseName(file.name)}-split.zip`);

  const view = <JobView runner={runner} title="Your PDFs are ready" backLabel="Split it another way" onStartOver={pdf.close} />;
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;

  const field = FIELDS[mode];
  return (
    <Panel>
      <FileBar pdf={pdf} />
      {info.pages === 1 ? (
        <Notice>This PDF has only one page, so there is nothing to split.</Notice>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Select
              label="Split by"
              value={mode}
              onChange={(event) => {
                const next = event.target.value as Mode;
                setMode(next);
                setText(FIELDS[next].start);
              }}
            >
              <option value="ranges">Page ranges</option>
              <option value="every">Number of pages</option>
              <option value="size">File size</option>
            </Select>
            <Input
              label={field.label}
              hint={field.hint}
              error={error}
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder={mode === "ranges" ? "1-3, 4-8, 9" : undefined}
              inputMode={mode === "ranges" ? undefined : "decimal"}
              autoComplete="off"
            />
          </div>
          <LossNotice infos={[info]} />
          <PageGrid
            count={info.pages}
            thumbnails={thumbnails}
            look={(page) => {
              const files = (groups ?? []).flatMap((group, index) => (group.includes(page) ? [index + 1] : []));
              return files.length ? { tone: "brand", note: `File ${files.join(", ")}` } : { tone: "plain" };
            }}
          />
          {view}
          <ActionBar>
            <p className="text-sm text-muted sm:self-center" aria-live="polite">
              {groups?.length ? `Makes ${plural(groups.length, "file")}.` : maxBytes ? "The number of files depends on what fits." : "Nothing to split yet. Fill in the box above."}
            </p>
            <Button size="lg" onClick={split} disabled={!maxBytes && !groups?.length}>
              Split PDF
            </Button>
          </ActionBar>
        </>
      )}
    </Panel>
  );
}
