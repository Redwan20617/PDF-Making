"use client";
import { Copy } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/field";
import { toast } from "@/components/ui/toast";
import { baseName, plural } from "@/lib/format";
import { formatRanges } from "@/lib/pages";
import { PdfError } from "@/lib/pdf/error";
import type { FoundTable, Structure } from "@/lib/pdf/structure";
import { Comparison } from "./comparison";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob, type Output } from "./job";
import { PageGrid, PagesField, usePageChoice } from "./page-grid";
import { Missing, ReadScan } from "./pdf-to-text-tool";
import { FileBar, SinglePdf, type OnePdf } from "./single-pdf";

type Format = "md" | "html" | "epub" | "json";

export const PdfToMarkdownTool = () => <SinglePdf>{(pdf) => <Convert pdf={pdf} to="md" name="Markdown" title="Your Markdown file is ready" />}</SinglePdf>;
export const PdfToHtmlTool = () => <SinglePdf>{(pdf) => <Convert pdf={pdf} to="html" name="HTML" title="Your web page is ready" />}</SinglePdf>;
export const PdfToEpubTool = () => <SinglePdf>{(pdf) => <Convert pdf={pdf} to="epub" name="EPUB" title="Your e-book is ready" />}</SinglePdf>;
export const PdfToJsonTool = () => <SinglePdf>{(pdf) => <Convert pdf={pdf} to="json" name="JSON" title="Your JSON file is ready" />}</SinglePdf>;
export const PdfToCsvTool = () => <SinglePdf>{(pdf) => <Tables pdf={pdf} />}</SinglePdf>;
export const ExtractTablesTool = () => <SinglePdf>{(pdf) => <Tables pdf={pdf} excel />}</SinglePdf>;

function ChoosePages({ pdf: { info, thumbnails }, choice }: { pdf: OnePdf; choice: ReturnType<typeof usePageChoice> }) {
  if (info.pages < 2) return null;
  return (
    <>
      <PagesField label="Pages" hint="Type page numbers, or select pages below." choice={choice} />
      <PageGrid count={info.pages} thumbnails={thumbnails} onToggle={choice.toggle} look={(page) => ({ tone: choice.has(page) ? "brand" : "plain" })} />
    </>
  );
}

function Convert({ pdf, to, name, title }: { pdf: OnePdf; to: Format; name: string; title: string }) {
  const { file, info } = pdf;
  const runner = useJob();
  const choice = usePageChoice(info.pages, formatRanges(Array(info.pages).keys()));
  const [pictures, setPictures] = useState(to !== "md");
  const [tidy, setTidy] = useState(true);
  const [made, setMade] = useState<{ text: string; page?: boolean }>();
  const [scanned, setScanned] = useState(false);
  const { pages } = choice;

  const convert = () =>
    runner.run(async (work) => {
      setScanned(false);
      const [{ readStructure }, write] = await Promise.all([import("@/lib/pdf/structure"), import("@/lib/pdf/write-out")]);
      const read = await readStructure(file, pages, { whole: to === "json" || !tidy, pictures: pictures && to !== "json" }, work);
      if (read.empty.length === pages.length && !(pictures && write.picturesOf(read).length && to !== "md")) {
        setScanned(true);
        throw new PdfError(`There's no text ${pages.length === 1 ? "on this page. It's a picture, such as a scan or a photo, or it's blank" : "on these pages. They're pictures, such as a scan or photos, or they're blank"}.`);
      }
      const base = baseName(file.name);
      const outputs: Output[] = [];
      const add = (text: string, type: string) => outputs.push({ name: `${base}.${to}`, blob: new Blob([text], { type }), detail: plural(pages.length, "page") });
      if (to === "epub") outputs.push({ name: `${base}.epub`, blob: await write.toEpub(read), detail: plural(pages.length, "page") });
      const text = to === "md" ? write.toMarkdown(read) : to === "json" ? write.toJson(read) : await write.toHtml(read);
      if (to === "md") add(text, "text/markdown");
      if (to === "json") add(text, "application/json");
      if (to === "html") add(text, "text/html");
      if (to === "md") outputs.push(...write.picturesOf(read));
      setMade({ text, page: to === "html" || to === "epub" });
      return { outputs, note: <Notes file={file} read={read} /> };
    }, `${baseName(file.name)}-${to}.zip`);

  const view = (
    <JobView runner={runner} title={title} backLabel="Change options" onStartOver={pdf.close}>
      {made && <Look made={made} />}
    </JobView>
  );
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;
  return (
    <Panel>
      <FileBar pdf={pdf} />
      <ChoosePages pdf={pdf} choice={choice} />
      {to !== "json" && (
        <div className="grid gap-3 text-sm">
          <Check checked={pictures} onChange={setPictures} label={to === "md" ? "Save the pictures too, as separate files" : "Keep the pictures"} />
          <Check checked={tidy} onChange={setTidy} label="Leave out headers, footers and page numbers that repeat" />
        </div>
      )}
      {view}
      {runner.job.state === "failed" && scanned && <ReadScan file={file} />}
      <ActionBar>
        <p className="text-sm text-muted sm:self-center" aria-live="polite">
          {pages.length ? `Converts ${plural(pages.length, "page")}.` : "No pages selected."}
        </p>
        <Button size="lg" onClick={convert} disabled={!pages.length}>
          Convert to {name}
        </Button>
      </ActionBar>
    </Panel>
  );
}

const Check = ({ checked, onChange, label }: { checked: boolean; onChange: (checked: boolean) => void; label: string }) => (
  <label className="flex items-start gap-3">
    <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="mt-0.5 size-4 shrink-0 accent-brand-600" />
    {label}
  </label>
);

const Notes = ({ file, read: { empty, wrong }, tables }: { file: File; read: Structure; tables?: boolean }) => (
  <div className="grid gap-3 text-left">
    <p>{tables ? "Rows and columns are worked out from how the page looks. Compare each table with the page before you use its numbers." : "Headings, lists and tables are worked out from how the page looks, so check them. Drawings made of lines, such as charts, aren't included."}</p>
    {(empty.length > 0 || wrong.length > 0) && <Missing file={file} made={{ empty, wrong }} />}
  </div>
);

const MOST = 30_000; // letters to show. More would make the page slow

function Look({ made: { text, page } }: { made: { text: string; page?: boolean } }) {
  return (
    <section aria-label="Preview" className="grid gap-3 border-t border-line pt-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base">Preview</h2>
        {!page && (
          <Button variant="secondary" onClick={() => navigator.clipboard.writeText(text).then(() => toast("Text copied.", "success"), () => toast("Your browser didn't allow copying. Download the file instead.", "warning"))}>
            <Copy className="size-4" aria-hidden />
            Copy all
          </Button>
        )}
      </div>
      {page ? (
        // The empty sandbox keeps anything in the document from running.
        <iframe title="Preview of the new file" sandbox="" srcDoc={text} className="h-[28rem] w-full rounded-control border border-line bg-white" />
      ) : (
        <>
          <pre tabIndex={0} className="max-h-[28rem] overflow-auto rounded-control border border-line bg-canvas p-4 font-mono text-sm break-words whitespace-pre-wrap">{text.slice(0, MOST)}</pre>
          {text.length > MOST && <p className="text-sm text-muted">This is the start. The file has all of it.</p>}
        </>
      )}
    </section>
  );
}

function Tables({ pdf, excel }: { pdf: OnePdf; excel?: boolean }) {
  const { file, info } = pdf;
  const runner = useJob();
  const choice = usePageChoice(info.pages, formatRanges(Array(info.pages).keys()));
  const [format, setFormat] = useState<"xlsx" | "csv">(excel ? "xlsx" : "csv");
  const [found, setFound] = useState<FoundTable[]>([]);
  const [scanned, setScanned] = useState(false);
  const { pages } = choice;

  const find = () =>
    runner.run(async (work) => {
      setScanned(false);
      const [{ readStructure, tablesIn }, { rowsIn }] = await Promise.all([import("@/lib/pdf/structure"), import("@/lib/pdf/tables")]);
      const read = await readStructure(file, [...pages].sort((a, b) => a - b), {}, work);
      const tables = tablesIn(read);
      if (!tables.length) {
        setScanned(read.empty.length > 0);
        throw new PdfError(read.empty.length === pages.length ? "These pages are pictures without text, such as a scan, so no table can be read." : `No table was found on ${pages.length === 1 ? "this page" : "these pages"}. A table that's a picture, or whose columns don't line up, can't be read.`);
      }
      setFound(tables);
      const base = baseName(file.name);
      const detail = plural(tables.length, "table");
      const note = <Notes file={file} read={read} tables />;
      if (format === "xlsx") return { outputs: [{ name: `${base}-tables.xlsx`, blob: (await import("@/lib/pdf/write-excel")).toExcel(tables), detail }], note };
      const { toCsv } = await import("@/lib/csv");
      return { outputs: tables.map((table, i) => ({ name: tables.length > 1 ? `${base}-table-${i + 1}.csv` : `${base}.csv`, blob: toCsv(rowsIn(table).map((row) => row.map((text) => text.replace(/\s*\n\s*/g, " ")))), detail: `Page ${table.page}` })), note };
    }, `${baseName(file.name)}-tables.zip`);

  const view = (
    <JobView runner={runner} title={`${plural(found.length, "table")} found`} backLabel="Change options" onStartOver={pdf.close}>
      {found.length > 0 && <Comparison title="Check the tables" after={file} pages={info.pages} start={found[0].page - 1} alt="your PDF" beside={(page) => <TablesOn tables={found.filter((table) => table.page === page + 1)} />} />}
    </JobView>
  );
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;
  return (
    <Panel>
      <FileBar pdf={pdf} />
      <ChoosePages pdf={pdf} choice={choice} />
      {excel && (
        <Select label="Save as" value={format} onChange={(event) => setFormat(event.target.value as "xlsx" | "csv")} hint={format === "xlsx" ? "One file with a sheet for each table. Numbers can be added up." : "One file for each table, which any app can open."}>
          <option value="xlsx">Excel (XLSX)</option>
          <option value="csv">CSV</option>
        </Select>
      )}
      {view}
      {runner.job.state === "failed" && scanned && <ReadScan file={file} />}
      <ActionBar>
        <p className="text-sm text-muted sm:self-center" aria-live="polite">
          {pages.length ? `Looks for tables on ${plural(pages.length, "page")}.` : "No pages selected."}
        </p>
        <Button size="lg" onClick={find} disabled={!pages.length}>
          {excel ? "Get tables" : "Convert to CSV"}
        </Button>
      </ActionBar>
    </Panel>
  );
}

const ROWS = 60; // to show of each table

function TablesOn({ tables }: { tables: FoundTable[] }) {
  if (!tables.length) return <span className="text-muted">No table starts on this page.</span>;
  return (
    <div className="grid gap-5">
      {tables.map(({ rows, columns, cells, head }, i) => (
        <div key={i} className="grid gap-1">
          <p className="text-muted">
            {plural(rows, "row")}, {plural(columns, "column")}
          </p>
          <div tabIndex={0} className="overflow-x-auto">
            <table className="border-collapse text-left text-sm">
              <tbody>
                {Array.from({ length: Math.min(rows, ROWS) }, (_, row) => (
                  <tr key={row}>
                    {cells.filter((cell) => cell.row === row).sort((a, b) => a.column - b.column).map(({ column, rows, columns, text }) => {
                      const Tag = head && row === 0 ? "th" : "td";
                      return (
                        <Tag key={column} rowSpan={rows} colSpan={columns} className="border border-line px-2 py-1 align-top whitespace-pre-line">
                          {text}
                        </Tag>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows > ROWS && <p className="text-muted">These are the first {ROWS} rows. The file has all of them.</p>}
        </div>
      ))}
    </div>
  );
}
