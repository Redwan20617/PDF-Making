"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/field";
import { formatBytes, plural } from "@/lib/format";
import { LIMITS } from "@/lib/limits";
import { isBijoy } from "@/lib/office";
import type { App } from "@/lib/office-file";
import type { WorkOptions } from "@/lib/pdf/document";
import { PdfError } from "@/lib/pdf/error";
import { Comparison } from "./comparison";
import { convertEach, NotConverted, type Failed } from "./convert-each";
import { FileList, useFileList, type Kind } from "./file-list";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob } from "./job";

/** What people should know about their PDFs: how many things were left out, and what else is different. */
type Said = { pictures: number; charts: number; empty: number; rules: number; hidden: number; changed: boolean; split: boolean; pictured: boolean };
const NOTHING: Said = { pictures: 0, charts: 0, empty: 0, rules: 0, hidden: 0, changed: false, split: false, pictured: false };

const FILES = {
  Word: { name: "Word files (DOCX)", accept: ".docx,.doc", known: /\.docx?$/i, zip: "word-to-pdf.zip" },
  Excel: { name: "Excel files (XLSX)", accept: ".xlsx,.xlsm,.xls", known: /\.xls[xm]?$/i, zip: "excel-to-pdf.zip" },
  PowerPoint: { name: "PowerPoint files (PPTX)", accept: ".pptx,.pptm,.ppsx,.ppt", known: /\.(ppt[xm]?|ppsx)$/i, zip: "powerpoint-to-pdf.zip" },
};
const kindOf = (app: App): Kind<{ type: string }> => ({
  name: FILES[app].name,
  accept: FILES[app].accept,
  matches: (file) => FILES[app].known.test(file.name),
  max: 20,
  unordered: true,
  async read(file) {
    if (file.size > LIMITS.webBytes) throw new PdfError(`This file is larger than ${formatBytes(LIMITS.webBytes)}, the most this tool can handle.`);
    await (await import("@/lib/office-file")).checkOffice(file, app);
    return { type: file.name.split(".").pop()!.toUpperCase() };
  },
});

async function toPdf(app: App, file: File, fit: boolean, work: WorkOptions) {
  const name = file.name.replace(/\.\w+$/, "");
  if (app === "Word") return (await import("@/lib/pdf/from-word")).wordToPdf(file, name, work);
  if (app === "PowerPoint") return (await import("@/lib/pdf/from-powerpoint")).powerPointToPdf(file, name, work);
  return (await import("@/lib/pdf/from-excel")).excelToPdf(file, name, fit, work);
}

/** Turns Word, Excel or PowerPoint files into PDFs in the browser. */
export function BrowserOfficeTool({ app }: { app: App }) {
  const [kind] = useState(() => kindOf(app));
  const list = useFileList(kind);
  const runner = useJob();
  const [fit, setFit] = useState(false);
  const [made, setMade] = useState<{ blob: Blob; pages: number }>();
  const { items, broken, ready } = list;

  const convert = () =>
    runner.run(async (work) => {
      const fonts = new Set<string>();
      const said = { ...NOTHING };
      const { outputs, failed } = await convertEach(items, work, ".pdf", async (file, work) => {
        const { blob, pages, fonts: replaced, missing, ...others } = await toPdf(app, file, fit, work);
        replaced.forEach((font) => fonts.add(font));
        const { pictures, charts, empty, rules, hidden } = { ...NOTHING, ...missing };
        const { changed, split, pictured } = { ...NOTHING, ...others };
        said.pictures += pictures;
        said.charts += charts;
        said.empty += empty;
        said.rules += rules;
        said.hidden += hidden;
        said.changed ||= changed;
        said.split ||= split;
        said.pictured ||= pictured;
        setMade({ blob, pages });
        return { blob, detail: plural(pages, "page") };
      });
      return { outputs, note: (failed.length > 0 || fonts.size > 0 || Object.values(said).some(Boolean)) && <Notes app={app} failed={failed} fonts={[...fonts]} {...said} /> };
    }, FILES[app].zip);

  const view = (
    <JobView
      runner={runner}
      title={items.length === 1 ? "Your PDF is ready" : "Your PDFs are ready"}
      backLabel={app === "Excel" ? "Change files or layout" : "Change files"}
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
      {app === "Excel" && <WideSheets fit={fit} onChange={setFit} />}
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

export const WideSheets = ({ fit, onChange }: { fit: boolean; onChange: (fit: boolean) => void }) => (
  <Select label="Wide sheets" hint={fit ? "Small text can be hard to read on very wide sheets." : "Columns that don't fit go on extra pages, as when you print."} value={String(fit)} onChange={(event) => onChange(event.target.value === "true")}>
    <option value="false">Keep the page setup in the file</option>
    <option value="true">Shrink to fit all columns on the page</option>
  </Select>
);

function Notes({ app, failed, fonts, pictures, charts, empty, rules, hidden, changed, split, pictured }: Said & { app: App; failed: Failed[]; fonts: string[] }) {
  const old = fonts.filter(isBijoy);
  const other = fonts.filter((font) => !isBijoy(font));
  return (
    <div className="grid gap-2 text-left">
      <NotConverted files={failed} />
      {split && <p>Some columns didn&apos;t fit on the page, so they&apos;re on pages of their own. To keep all columns together, go back and choose “Shrink to fit all columns on the page”.</p>}
      {old.length > 0 && <p>Bangla text in {old.join(", ")} will show the wrong letters. That&apos;s an old kind of font that this tool doesn&apos;t have. Change it with Bijoy to Unicode first, or save the file as PDF in {app}.</p>}
      {other.length > 0 && <p>This tool doesn&apos;t have {other.join(", ")}, so it used similar fonts. {app === "PowerPoint" ? "Check that lines still break where you want them." : "Check that lines and pages still break where you want them."}</p>}
      {charts > 0 && <p>This tool can&apos;t draw some kinds of charts and SmartArt, so they aren&apos;t in the PDF. Left out: {charts}. In {app}, copy each one, paste it as a picture, and convert the file again.</p>}
      {pictures > 0 && app === "Excel" && <p>Some pictures couldn&apos;t be drawn, so they aren&apos;t in the PDF: {pictures}. This happens with pictures in headers or inside a cell, and with EMF, WMF and TIFF pictures.</p>}
      {pictures > 0 && app !== "Excel" && <p>Browsers can&apos;t show some kinds of pictures, such as EMF, WMF and TIFF, so they aren&apos;t in the PDF. Left out: {pictures}.</p>}
      {empty > 0 && <p>Some formulas have no result stored in the file, so their cells are empty in the PDF: {empty}. Open the file in Excel, save it, and convert it again.</p>}
      {rules > 0 && <p>Some colors or icons in this file follow a formula, and this tool can&apos;t work those out. The numbers and texts are all there.</p>}
      {hidden > 0 && <p>Hidden slides aren&apos;t in the PDF: {hidden}. To include them, show them in PowerPoint, save the file, and convert it again.</p>}
      {changed && <p>Changes that were tracked in the file are shown as if you had accepted them. Comments are left out.</p>}
      {pictured && <p>Some letters, such as emoji, aren&apos;t in the fonts of this tool. They were added as pictures, so they can&apos;t be searched or copied.</p>}
    </div>
  );
}
