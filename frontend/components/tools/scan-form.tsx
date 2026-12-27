"use client";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/field";
import { baseName, formatBytes, plural } from "@/lib/format";
import { LIMITS, SERVER } from "@/lib/limits";
import { formatRanges } from "@/lib/pages";
import type { WorkOptions } from "@/lib/pdf/document";
import { PdfError } from "@/lib/pdf/error";
import type { OcrOptions } from "@/lib/pdf/read-scan";
import { FileList, useFileList, type Kind } from "./file-list";
import { IMAGES } from "./images-to-pdf-tool";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob, type Output } from "./job";
import { openLater, pageChoice, PageGrid, PagesField } from "./page-grid";

const isPdf = (file: File) => file.type === "application/pdf" || /\.pdf$/i.test(file.name);

type Info = { pages: number; detail: string };
const PICTURES: Kind<Info> = {
  ...IMAGES,
  name: "photos and screenshots (JPG, PNG)",
  max: LIMITS.scanPages,
  async read(file) {
    const { width, height } = await IMAGES.read(file);
    return { pages: 1, detail: `${width} × ${height}` };
  },
  picture: (file) => IMAGES.picture!(file, { width: 0, height: 0 }),
};
const SCANS: Kind<Info> = {
  ...PICTURES,
  name: "scans and photos (PDF, JPG, PNG)",
  accept: `.pdf,application/pdf,${IMAGES.accept}`,
  matches: (file) => isPdf(file) || IMAGES.matches(file),
  async read(file) {
    if (!isPdf(file)) return PICTURES.read(file);
    const { pages } = await (await import("@/lib/pdf/document")).inspectPdf(file);
    return { pages, detail: plural(pages, "page") };
  },
  picture: async (file, info) => (isPdf(file) ? (await import("@/lib/pdf/preview")).drawFirstPage(file) : PICTURES.picture!(file, info)),
};

const ON_SERVER: Kind<Info> = { ...SCANS, max: SERVER.ocrPages, maxBytes: SERVER.uploadBytes, place: "They're uploaded to our server when you start, and deleted as soon as you have the result." };

const LANGUAGES: Record<OcrOptions["language"], { name: string; hint: string }> = {
  both: { name: "Bangla and English", hint: "Also works for pages with only one of them." },
  bangla: { name: "Only Bangla", hint: "Makes slightly fewer mistakes, but English words come out wrong." },
  english: { name: "Only English", hint: "Bangla comes out wrong." },
};

export type Scans = {
  /** One PDF. Pictures have become its pages. */
  file: File;
  name: string;
  language: OcrOptions["language"];
  /** What to read, counted from 0, and the same for our server. */
  chosen: number[];
  pages: string;
  count: number;
  unit: "page" | "picture";
};
type Props = {
  /** `server`: scans, which are sent to our server. The others are read here. */
  kind?: "scans" | "pictures" | "server";
  title: string;
  action: string;
  /** More to choose, next to the language. */
  options?: (hasPdf: boolean) => ReactNode;
  work: (scans: Scans, options: Required<WorkOptions>) => Promise<{ outputs: Output[]; note?: ReactNode }>;
  /** Shown under a finished result. */
  children: ReactNode;
};

/** What all tools for scans share: choosing either one PDF and its pages, or pictures, and the language. */
export function ScanForm({ kind: which = "scans", title, action, options, work, children }: Props) {
  const kind = { scans: SCANS, pictures: PICTURES, server: ON_SERVER }[which];
  const { max, maxBytes = LIMITS.totalBytes } = kind;
  const list = useFileList(kind);
  const runner = useJob();
  const [language, setLanguage] = useState<OcrOptions["language"]>("both");
  const [typed, setTyped] = useState<Record<number, string>>({});
  const { items, broken, ready } = list;

  // Either one PDF, whose pages can be chosen, or pictures that become the pages of one new PDF.
  const pdf = items.find(({ file }) => isPdf(file));
  const mixed = !!pdf && items.length > 1;
  const count = pdf?.info?.pages ?? 0;
  const choice = pageChoice(count, (pdf && typed[pdf.id]) ?? (count === 1 ? "1" : `1-${Math.min(count, max)}`), (text) => pdf && setTyped({ ...typed, [pdf.id]: text }));
  const pages = [...choice.pages].sort((a, b) => a - b);
  const thumbnails = useMemo(() => pdf && openLater(pdf.file), [pdf?.file]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => thumbnails?.close(), [thumbnails]);

  const start = () =>
    runner.run(async (options) => {
      const name = baseName(items[0].file.name);
      if (pdf) return work({ file: pdf.file, name, language, chosen: pages, pages: formatRanges(pages).replaceAll(" ", ""), count, unit: "page" }, options);
      const { blob } = await (await import("@/lib/pdf/from-images")).imagesToPdf(items.map(({ file }) => file), { size: "a4", margin: 0 }, options);
      if (blob.size > maxBytes) throw new PdfError(`These pictures are larger than ${formatBytes(maxBytes)} together, the most this tool can handle. Use fewer at a time.`);
      const file = new File([blob], "pictures.pdf", { type: blob.type });
      return work({ file, name, language, chosen: items.map((_, index) => index), pages: "", count: items.length, unit: "picture" }, options);
    });

  const view = (
    <JobView
      runner={runner}
      title={title}
      backLabel="Change file or options"
      onStartOver={() => {
        list.clear();
        runner.reset();
      }}
    >
      {children}
    </JobView>
  );
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;

  const tooMany = pages.length > max;
  const content = (
    <FileList list={list} describe={({ detail }) => detail}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Select label="Language" hint={LANGUAGES[language].hint} value={language} onChange={(event) => setLanguage(event.target.value as OcrOptions["language"])}>
          {Object.entries(LANGUAGES).map(([key, { name }]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </Select>
        {options?.(!!pdf)}
      </div>
      {!mixed && count > 1 && (
        <>
          <PagesField label="Pages" hint={count > max ? `Up to ${max} at a time. Type page numbers, or select pages below.` : "Type page numbers, or select pages below."} choice={choice} />
          <PageGrid count={count} thumbnails={thumbnails} onToggle={choice.toggle} look={(page) => ({ tone: choice.has(page) ? "brand" : "plain" })} />
        </>
      )}
      {view}
      <ActionBar>
        <p className="text-sm text-muted sm:self-center" aria-live="polite">
          {mixed
            ? "Choose one PDF, or only pictures."
            : tooMany
              ? `Choose up to ${max} pages at a time.`
              : pdf?.info && !pages.length
                ? "No pages selected."
                : which === "server"
                  ? `Uploads ${items.length === 1 ? "your file" : "your files"} to our server, then deletes ${items.length === 1 ? "it" : "them"}.`
                  : "Reads on your device. The first time, your browser fetches up to 6 MB for that."}
        </p>
        <Button size="lg" onClick={start} disabled={!ready || mixed || (!!pdf && !pages.length) || tooMany}>
          {!ready && !broken ? "Checking files" : action}
        </Button>
      </ActionBar>
    </FileList>
  );
  return items.length ? <Panel>{content}</Panel> : content;
}
