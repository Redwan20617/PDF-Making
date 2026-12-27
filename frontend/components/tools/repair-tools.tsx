"use client";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dropzone } from "@/components/ui/dropzone";
import { Notice } from "@/components/ui/notice";
import { baseName, formatBytes, plural } from "@/lib/format";
import { takeHandedOff } from "@/lib/handoff";
import { LIMITS } from "@/lib/limits";
import { namePages } from "@/lib/pages";
import { PdfError } from "@/lib/pdf/error";
import { Comparison } from "./comparison";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob } from "./job";
import { FileBar, SinglePdf, type OnePdf } from "./single-pdf";

/** Takes any file, because a damaged one can't be opened first to look at it. */
export function RepairTool() {
  const runner = useJob();
  const [made, setMade] = useState<{ blob: Blob; pages: number; title: string }>();

  const repair = ([file, ...more]: File[]) =>
    runner.run(async (work) => {
      if (more.length) throw new PdfError("This tool works on one PDF at a time.");
      if (file.size > LIMITS.totalBytes) throw new PdfError(`${file.name} is larger than ${formatBytes(LIMITS.totalBytes)}, the most this tool can handle.`);
      const { blob, pages, found, hurt, empty } = await (await import("@/lib/pdf/repair")).repairPdf(file, work);
      const lost = hurt.length + empty.length > 0;
      setMade({ blob, pages, title: found.length ? "Your PDF is repaired" : lost ? "Something in this PDF is damaged" : "No damage found" });
      const note = (
        <div className="grid gap-2 text-left">
          {found.length > 0 && (
            <ul className={found.length > 1 ? "grid list-disc gap-1 pl-4" : undefined}>
              {found.map((one) => (
                <li key={one}>{one}</li>
              ))}
            </ul>
          )}
          {hurt.length > 0 && <p>Something on {namePages(hurt)} is damaged, such as text, a picture or a font. It can look wrong, or be missing.</p>}
          {empty.length > 0 && <p>{namePages(empty).replace(/^p/, "P")} {empty.length === 1 ? "shows" : "show"} nothing. What was there is lost, or {empty.length === 1 ? "it was" : "they were"} always blank.</p>}
          {found.length || lost ? (
            <p>Look at every page before you delete the old file. Repairing can&apos;t bring back what is no longer in it.</p>
          ) : (
            <p>This is a freshly written copy, in case an app still has trouble with the old one.</p>
          )}
        </div>
      );
      return { outputs: [{ name: `${baseName(file.name)}-repaired.pdf`, blob, detail: plural(pages, "page") }], note };
    });

  const repairRef = useRef(repair);
  useEffect(() => {
    const files = takeHandedOff();
    if (files.length) void repairRef.current(files);
  }, []);

  const view = (
    <JobView runner={runner} title={made?.title ?? ""} backLabel="Repair another PDF">
      {made && <Comparison title="Look at every page" after={made.blob} pages={made.pages} />}
    </JobView>
  );
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;
  return (
    <div className="grid gap-4">
      {view}
      <Dropzone title="Drop your damaged PDF here" buttonLabel="Choose a PDF" accept=".pdf,application/pdf" multiple={false} onFiles={repair} hint={`One PDF, up to ${formatBytes(LIMITS.totalBytes)}. It stays on your device, and it isn't changed.`} />
    </div>
  );
}

export const WebTool = () => <SinglePdf>{(pdf) => <Web pdf={pdf} />}</SinglePdf>;

function Web({ pdf }: { pdf: OnePdf }) {
  const { file } = pdf;
  const runner = useJob();
  const [made, setMade] = useState<{ blob: Blob; pages: number }>();
  const optimize = () =>
    runner.run(async (work) => {
      const { blob, pages, already } = await (await import("@/lib/pdf/web")).forWeb(file, work);
      setMade({ blob, pages });
      return {
        outputs: [{ name: `${baseName(file.name)}-web.pdf`, blob, detail: plural(pages, "page") }],
        note: already ? "Your PDF was already set up this way, so the new one opens just as fast." : "Upload this one to your website. Browsers can show its first page before the rest has arrived.",
      };
    });

  if (isBusyOrDone(runner)) {
    return (
      <Panel>
        <JobView runner={runner} title="Your PDF is ready for the web" backLabel="Back" onStartOver={pdf.close}>
          {made && <Comparison title="Look at the new PDF" after={made.blob} pages={made.pages} />}
        </JobView>
      </Panel>
    );
  }
  return (
    <Panel>
      <FileBar pdf={pdf} />
      <Notice>This changes the order of the parts inside the file, not how it looks or how large it is. To make a file smaller, use a compress tool.</Notice>
      <JobView runner={runner} title="" backLabel="" />
      <ActionBar>
        <p className="text-sm text-muted sm:self-center">Nothing is uploaded.</p>
        <Button size="lg" onClick={optimize}>
          Optimize for web
        </Button>
      </ActionBar>
    </Panel>
  );
}
