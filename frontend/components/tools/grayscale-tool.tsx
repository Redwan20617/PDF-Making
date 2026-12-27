"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { baseName } from "@/lib/format";
import { formatRanges } from "@/lib/pages";
import { Comparison } from "./comparison";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob } from "./job";
import { FileBar, SinglePdf, type OnePdf } from "./single-pdf";

export const GrayscaleTool = () => <SinglePdf>{(pdf) => <Grayscale pdf={pdf} />}</SinglePdf>;

function Grayscale({ pdf }: { pdf: OnePdf }) {
  const { file, info } = pdf;
  const runner = useJob();
  const [after, setAfter] = useState<Blob>();

  const save = () =>
    runner.run(async (work) => {
      const { grayscalePdf } = await import("@/lib/pdf/grayscale");
      const { blob, left } = await grayscalePdf(file, work);
      setAfter(blob);
      return {
        outputs: [{ name: `${baseName(file.name)}-gray.pdf`, blob }],
        note: left.length ? `Some color is still there on page ${formatRanges(left)}. It's stored in a way this tool can't change.` : undefined,
      };
    });

  const view = (
    <JobView runner={runner} title="Your gray PDF is ready" backLabel="Back" onStartOver={pdf.close}>
      {after && <Comparison title="Compare the pages" before={file} after={after} pages={info.pages} name="Gray" />}
    </JobView>
  );
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;

  return (
    <Panel>
      <FileBar pdf={pdf} />
      {view}
      <ActionBar>
        <p className="text-sm text-muted sm:self-center">Changes text, drawings and pictures on every page. Your original file stays as it is.</p>
        <Button size="lg" onClick={save}>
          Make it gray
        </Button>
      </ActionBar>
    </Panel>
  );
}
