"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { formatBytes, plural } from "@/lib/format";
import { LIMITS } from "@/lib/limits";
import { isBijoy } from "@/lib/office";
import { PdfError } from "@/lib/pdf/error";
import { Comparison } from "./comparison";
import { convertEach, NotConverted, type Failed } from "./convert-each";
import { FileList, useFileList, type Kind } from "./file-list";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob } from "./job";

const KIND: Kind<{ type: string }> = {
  name: "Word files (DOCX)",
  accept: ".docx,.doc",
  matches: (file) => /\.docx?$/i.test(file.name),
  max: 20,
  unordered: true,
  async read(file) {
    if (file.size > LIMITS.webBytes) throw new PdfError(`This file is larger than ${formatBytes(LIMITS.webBytes)}, the most this tool can handle.`);
    await (await import("@/lib/word")).checkWord(file);
    return { type: "DOCX" };
  },
};
type Said = { failed: Failed[]; fonts: string[]; pictures: number; charts: number; changed: boolean; pictured: boolean };

/** Turns Word files into PDFs in the browser. */
export function WordTool() {
  const list = useFileList(KIND);
  const runner = useJob();
  const [made, setMade] = useState<{ blob: Blob; pages: number }>();
  const { items, broken, ready } = list;

  const convert = () =>
    runner.run(async (work) => {
      const { wordToPdf } = await import("@/lib/pdf/from-word");
      const fonts = new Set<string>();
      const said = { pictures: 0, charts: 0, changed: false, pictured: false };
      const { outputs, failed } = await convertEach(items, work, "pdf", async (file, work) => {
        const { blob, pages, fonts: missing, missing: lost, changed, pictured } = await wordToPdf(file, file.name.replace(/\.\w+$/, ""), work);
        missing.forEach((font) => fonts.add(font));
        said.pictures += lost.pictures;
        said.charts += lost.charts;
        said.changed ||= changed;
        said.pictured ||= pictured;
        setMade({ blob, pages });
        return { blob, detail: plural(pages, "page") };
      });
      return { outputs, note: (failed.length > 0 || fonts.size > 0 || Object.values(said).some(Boolean)) && <Notes failed={failed} fonts={[...fonts]} {...said} /> };
    }, "word-to-pdf.zip");

  const view = (
    <JobView
      runner={runner}
      title={items.length === 1 ? "Your PDF is ready" : "Your PDFs are ready"}
      backLabel="Change files"
      onStartOver={() => {
        list.clear();
        runner.reset();
      }}
    >
      {made && items.length === 1 && <Comparison title="Look at the new PDF" after={made.blob} pages={made.pages} />}
    </JobView>
  );
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;

  const content = (
    <FileList list={list} describe={({ type }) => type}>
      {view}
      <ActionBar>
        <Button size="lg" onClick={convert} disabled={!ready}>
          {!ready && !broken ? "Checking files" : items.length === 1 ? "Convert to PDF" : `Convert ${items.length} files to PDF`}
        </Button>
      </ActionBar>
    </FileList>
  );
  return items.length ? <Panel>{content}</Panel> : content;
}

function Notes({ failed, fonts, pictures, charts, changed, pictured }: Said) {
  const old = fonts.filter(isBijoy);
  const other = fonts.filter((font) => !isBijoy(font));
  return (
    <div className="grid gap-2 text-left">
      <NotConverted files={failed} />
      {old.length > 0 && <p>Bangla text in {old.join(", ")} will show the wrong letters. That&apos;s an old kind of font that this tool doesn&apos;t have. Convert the text to Unicode first, or save the file as PDF in Word.</p>}
      {other.length > 0 && <p>This tool doesn&apos;t have {other.join(", ")}, so it used similar fonts. Check that lines and pages still break where you want them.</p>}
      {charts > 0 && <p>This tool can&apos;t draw charts and SmartArt, so they aren&apos;t in the PDF. Left out: {charts}. In Word, copy each one, paste it as a picture, and convert the file again.</p>}
      {pictures > 0 && <p>Browsers can&apos;t show some kinds of pictures, such as EMF, WMF and TIFF, so they aren&apos;t in the PDF. Left out: {pictures}.</p>}
      {changed && <p>Changes that were tracked in the file are shown as if you had accepted them. Comments are left out.</p>}
      {pictured && <p>Some letters, such as emoji, aren&apos;t in the fonts of this tool. They were added as pictures, so they can&apos;t be searched or copied.</p>}
    </div>
  );
}
