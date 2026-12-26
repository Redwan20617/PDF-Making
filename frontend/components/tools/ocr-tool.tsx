"use client";
import "@fontsource/noto-sans-bengali/bengali-400.css";
import { Copy, Download } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/field";
import { toast } from "@/components/ui/toast";
import { baseName, formatBytes, plural } from "@/lib/format";
import { SERVER } from "@/lib/limits";
import { readScan, type OcrOptions, type Reading } from "@/lib/ocr";
import { formatRanges } from "@/lib/pages";
import { PdfError } from "@/lib/pdf/error";
import { Comparison } from "./comparison";
import { FileList, useFileList, type Kind } from "./file-list";
import { IMAGES } from "./images-to-pdf-tool";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob } from "./job";
import { openLater, pageChoice, PageGrid, PagesField } from "./page-grid";

const MOST = SERVER.ocrPages;
const isPdf = (file: File) => file.type === "application/pdf" || /\.pdf$/i.test(file.name);

type Info = { pages: number; detail: string };
const PICTURES: Kind<Info> = {
  ...IMAGES,
  name: "photos and screenshots (JPG, PNG)",
  max: MOST,
  place: "They're uploaded to our server when you press Read text, and deleted as soon as you have the result.",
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
    if (file.size > SERVER.uploadBytes) throw new PdfError(`This file is larger than ${formatBytes(SERVER.uploadBytes)}, the most this tool can handle.`);
    const { pages } = await (await import("@/lib/pdf/document")).inspectPdf(file);
    return { pages, detail: plural(pages, "page") };
  },
  picture: async (file, info) => (isPdf(file) ? (await import("@/lib/pdf/preview")).drawFirstPage(file) : PICTURES.picture!(file, info)),
};

const LANGUAGES: Record<OcrOptions["language"], { name: string; hint: string }> = {
  both: { name: "Bangla and English", hint: "Also works for pages with only one of them." },
  bangla: { name: "Only Bangla", hint: "Makes slightly fewer mistakes, but English words come out wrong." },
  english: { name: "Only English", hint: "Bangla comes out wrong." },
};

type Made = Reading & { texts: string[]; pdf: Blob; pages: number };

/** `textOnly`: the visitor wants the words, not a new PDF. */
export function OcrTool({ textOnly }: { textOnly?: boolean }) {
  const list = useFileList(textOnly ? PICTURES : SCANS);
  const runner = useJob();
  const [language, setLanguage] = useState<OcrOptions["language"]>("both");
  const [again, setAgain] = useState(false);
  const [typed, setTyped] = useState<Record<number, string>>({});
  const [made, setMade] = useState<Made>();
  const { items, broken, ready } = list;

  // Either one PDF, whose pages can be chosen, or pictures that become the pages of one new PDF.
  const pdf = items.find(({ file }) => isPdf(file));
  const mixed = !!pdf && items.length > 1;
  const count = pdf?.info?.pages ?? 0;
  const choice = pageChoice(count, (pdf && typed[pdf.id]) ?? (count === 1 ? "1" : `1-${Math.min(count, MOST)}`), (text) => pdf && setTyped({ ...typed, [pdf.id]: text }));
  const pages = [...choice.pages].sort((a, b) => a - b);
  const thumbnails = useMemo(() => pdf && openLater(pdf.file), [pdf?.file]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => thumbnails?.close(), [thumbnails]);
  const name = items.length ? baseName(items[0].file.name) : "";

  const read = () =>
    runner.run(async (work) => {
      setMade(undefined);
      let file = pdf?.file;
      if (!file) {
        const { blob } = await (await import("@/lib/pdf/from-images")).imagesToPdf(items.map(({ file }) => file), { size: "a4", margin: 0 }, work);
        if (blob.size > SERVER.uploadBytes) throw new PdfError(`These pictures are larger than ${formatBytes(SERVER.uploadBytes)} together, the most this tool can handle. Read fewer at a time.`);
        file = new File([blob], "pictures.pdf", { type: blob.type });
      }
      const { blob, ...result } = await readScan(file, { language, again, pages: pdf ? formatRanges(pages).replaceAll(" ", "") : "" }, work);
      const made = { ...result, pdf: blob, pages: pdf ? count : items.length };
      setMade(made);
      const detail = `${plural(made.read.length, pdf ? "page" : "picture")} read`;
      return {
        outputs: [textOnly ? { name: `${name}.txt`, blob: new Blob([whole(made)], { type: "text/plain" }), detail } : { name: `${name}-searchable.pdf`, blob, detail }],
        note: <Notes made={made} />,
      };
    });

  const view = (
    <JobView
      runner={runner}
      title={textOnly ? "Your text is ready" : "Your searchable PDF is ready"}
      backLabel="Change file or options"
      onStartOver={() => {
        list.clear();
        runner.reset();
      }}
    >
      {made && (
        <>
          <Comparison title="Check what was read" after={made.pdf} pages={made.pages} start={made.read[0] - 1} beside={(page) => <PageText made={made} page={page + 1} />} />
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={() => navigator.clipboard.writeText(whole(made)).then(() => toast("Text copied.", "success"), () => toast("Your browser didn't allow copying. Select the text and copy it yourself.", "warning"))}>
              <Copy className="size-4" aria-hidden />
              Copy all text
            </Button>
            {!textOnly && (
              <Button variant="secondary" onClick={() => save(`${name}.txt`, whole(made))}>
                <Download className="size-4" aria-hidden />
                Download as text
              </Button>
            )}
          </div>
        </>
      )}
    </JobView>
  );
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;

  const tooMany = pages.length > MOST;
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
        {pdf && (
          <Select
            label="Scans that already have text"
            hint={again ? "Replaces the text that a scanner stored." : "Choose to read them again if searching or copying gives wrong words."}
            value={String(again)}
            onChange={(event) => setAgain(event.target.value === "true")}
          >
            <option value="false">Leave them as they are</option>
            <option value="true">Read them again</option>
          </Select>
        )}
      </div>
      {!mixed && count > 1 && (
        <>
          <PagesField label="Pages" hint={count > MOST ? `Up to ${MOST} at a time. Type page numbers, or select pages below.` : "Type page numbers, or select pages below."} choice={choice} />
          <PageGrid count={count} thumbnails={thumbnails} onToggle={choice.toggle} look={(page) => ({ tone: choice.has(page) ? "brand" : "plain" })} />
        </>
      )}
      {view}
      <ActionBar>
        <p className="text-sm text-muted sm:self-center" aria-live="polite">
          {mixed
            ? "Choose one PDF, or only pictures."
            : tooMany
              ? `Choose up to ${MOST} pages at a time.`
              : pdf?.info && !pages.length
                ? "No pages selected."
                : `Uploads ${items.length === 1 ? "your file" : "your files"} to our server, then deletes ${items.length === 1 ? "it" : "them"}.`}
        </p>
        <Button size="lg" onClick={read} disabled={!ready || mixed || (!!pdf && !pages.length) || tooMany}>
          {!ready && !broken ? "Checking files" : "Read text"}
        </Button>
      </ActionBar>
    </FileList>
  );
  return items.length ? <Panel>{content}</Panel> : content;
}

/** Everything that was read, with page numbers when there are several pages. */
const whole = ({ read, texts }: Made) => `${read.length > 1 ? texts.map((text, index) => `— ${read[index]} —\n\n${text}`).join("\n\n") : texts[0]}\n`;

function save(name: string, text: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

function PageText({ made: { read, texts, kept, empty }, page }: { made: Made; page: number }) {
  const place = read.indexOf(page);
  if (place >= 0) return texts[place];
  return <span className="text-muted">{kept.includes(page) ? "This page already had text, so it wasn't read." : empty.includes(page) ? "No words could be read on this page." : "This page wasn't chosen."}</span>;
}

/** What the visitor should check, and why some pages were left out. */
function Notes({ made: { kept, empty, unsure, wrong } }: { made: Made }) {
  const list = (pages: number[]) => `${pages.length === 1 ? "Page" : "Pages"} ${formatRanges(pages.map((page) => page - 1))}`;
  const texts = [
    unsure.length > 0 && `${list(unsure)} ${unsure.length === 1 ? "was" : "were"} hard to read, so expect more mistakes there.`,
    empty.length > 0 && `${list(empty)}: no words could be read. ${empty.length === 1 ? "It" : "They"} may be blank, blurry or handwritten.`,
    kept.length > 0 && `${list(kept)} already had text, so we left ${kept.length === 1 ? "it as it was" : "them as they were"}.`,
    wrong.length > 0 && `${list(wrong)} ${wrong.length === 1 ? "stores" : "store"} other letters than ${wrong.length === 1 ? "it shows" : "they show"}, as old Bangla fonts do. You can search now, but copy the words from here: copying them from the PDF can still give the old letters.`,
  ].filter(Boolean);
  return (
    <div className="grid gap-2 text-left">
      {texts.length > 0 && <p>{texts.join(" ")}</p>}
      <p>Some letters are always read wrong. Check names, numbers and dates against the page.</p>
    </div>
  );
}
