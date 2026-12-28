"use client";
import { FileCode } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dropzone } from "@/components/ui/dropzone";
import { Select, TextArea } from "@/components/ui/field";
import { Notice } from "@/components/ui/notice";
import { baseName, formatBytes, plural } from "@/lib/format";
import { LIMITS } from "@/lib/limits";
import { explain } from "@/lib/pdf/error";
import type { HtmlOptions } from "@/lib/pdf/from-html";
import { Comparison } from "./comparison";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob } from "./job";

/** Turns a saved web page, or HTML that's pasted here, into a PDF. */
export function HtmlTool() {
  const runner = useJob();
  const [html, setHtml] = useState<string>();
  const [file, setFile] = useState<File>();
  const [problem, setProblem] = useState<string>();
  const [paper, setPaper] = useState<HtmlOptions["paper"]>("a4");
  const [wide, setWide] = useState(false);
  const [margin, setMargin] = useState(36);
  const [made, setMade] = useState<{ blob: Blob; pages: number }>();

  async function open([one]: File[]) {
    setProblem(undefined);
    if (one.size > LIMITS.webBytes) return setProblem(`${one.name} is ${formatBytes(one.size)}. The limit is ${formatBytes(LIMITS.webBytes)}.`);
    try {
      setHtml(await (await import("@/lib/web-page")).openWebPage(one));
      setFile(one);
    } catch (error) {
      setProblem(explain(error, `${one.name} couldn't be opened.`));
    }
  }
  function restart() {
    setHtml(undefined);
    setFile(undefined);
    runner.reset();
  }

  const make = () =>
    runner.run(async (work) => {
      const name = file ? baseName(file.name) : "web-page";
      const { blob, pages, pictured, missing } = await (await import("@/lib/pdf/from-html")).htmlToPdf(html!, { name, paper, wide, margin }, work);
      setMade({ blob, pages });
      const said = [
        missing.pictures > 0 && `${plural(missing.pictures, "picture")} of the page ${missing.pictures === 1 ? "isn't" : "aren't"} in your file, only the address, so the PDF doesn't have ${missing.pictures === 1 ? "it" : "them"}.`,
        missing.styles && "Some of the page's styles aren't in your file, so the PDF can look plainer than the page.",
        (missing.pictures > 0 || missing.styles) && !/\.mht(ml)?$/i.test(file?.name ?? "") && "To get everything, save the page in Chrome or Edge as “Webpage, Single File” and use that file.",
        pictured && "Some letters, such as emoji, aren't in the fonts of this tool. They were added as pictures, so they can't be searched or copied.",
      ].filter(Boolean);
      return { outputs: [{ name: `${name}.pdf`, blob, detail: plural(pages, "page") }], note: said.length > 0 && said.join(" ") };
    });

  const view = (
    <JobView runner={runner} title="Your PDF is ready" backLabel="Change the layout" onStartOver={restart}>
      {made && <Comparison title="Look at the new PDF" after={made.blob} pages={made.pages} />}
    </JobView>
  );
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;

  if (html === undefined) {
    return (
      <div className="grid gap-4">
        <Dropzone title="Drop your saved web page here" hint={`An HTML or MHTML file, up to ${formatBytes(LIMITS.webBytes)}. It stays on your device.`} accept=".html,.htm,.xhtml,.mhtml,.mht,text/html,multipart/related" buttonLabel="Choose file" multiple={false} onFiles={(files) => void open(files)} />
        {problem && <Notice tone="error">{problem}</Notice>}
        <Button variant="ghost" className="justify-self-center" onClick={() => setHtml("")}>
          Paste HTML instead
        </Button>
      </div>
    );
  }
  const long = !file && new Blob([html]).size > LIMITS.textBytes;
  return (
    <Panel>
      {file ? (
        <div className="flex items-center gap-3">
          <FileCode className="size-5 shrink-0 text-brand-600" aria-hidden />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium" title={file.name}>
              {file.name}
            </p>
            <p className="text-sm text-muted">{formatBytes(file.size)}</p>
          </div>
        </div>
      ) : (
        <TextArea label="Your HTML" rows={14} value={html} spellCheck={false} autoFocus={!html} error={long ? `This is more than ${formatBytes(LIMITS.textBytes)}. Save it as an HTML file and open that.` : undefined} style={{ fontFamily: "var(--font-mono, monospace)" }} onChange={(event) => setHtml(event.target.value)} />
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <Select label="Page size" value={paper} onChange={(event) => setPaper(event.target.value as typeof paper)}>
          <option value="a4">A4</option>
          <option value="letter">US Letter</option>
        </Select>
        <Select label="Direction" hint="Sideways gives wide tables more room." value={wide ? "wide" : "tall"} onChange={(event) => setWide(event.target.value === "wide")}>
          <option value="tall">Upright</option>
          <option value="wide">Sideways</option>
        </Select>
        <Select label="Margins" value={margin} onChange={(event) => setMargin(Number(event.target.value))}>
          <option value={0}>None</option>
          <option value={18}>Small</option>
          <option value={36}>Normal</option>
          <option value={72}>Large</option>
        </Select>
      </div>
      {view}
      <ActionBar>
        <Button variant="ghost" onClick={restart}>
          Start over
        </Button>
        <Button size="lg" onClick={make} disabled={!html.trim() || long}>
          Make PDF
        </Button>
      </ActionBar>
    </Panel>
  );
}
