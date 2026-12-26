"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { plural } from "@/lib/format";
import { LIMITS } from "@/lib/limits";
import type { PdfInfo } from "@/lib/pdf/document";
import { FileList, useFileList, type Kind } from "./file-list";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob } from "./job";
import { LossNotice } from "./loss-notice";

const PDFS: Kind<PdfInfo> = {
  name: "PDFs",
  accept: ".pdf,application/pdf",
  matches: (file) => file.type === "application/pdf" || /\.pdf$/i.test(file.name),
  max: LIMITS.mergeFiles,
  read: async (file) => (await import("@/lib/pdf/document")).inspectPdf(file),
  picture: async (file) => (await import("@/lib/pdf/preview")).drawFirstPage(file),
};

const outputName = (typed: string) => `${typed.trim().replace(/\.pdf$/i, "").replace(/[\\/:*?"<>|]/g, "-") || "merged"}.pdf`;

export function MergeTool() {
  const list = useFileList(PDFS);
  const runner = useJob();
  const [name, setName] = useState("merged.pdf");
  const { items, broken, ready } = list;

  const merge = () =>
    runner.run(async (options) => {
      const { mergePdfs } = await import("@/lib/pdf/merge");
      const { blob, pages } = await mergePdfs(items.map((item) => item.file), options);
      return { outputs: [{ name: outputName(name), blob, detail: `${plural(pages, "page")} from ${plural(items.length, "file")}` }] };
    });

  const view = (
    <JobView
      runner={runner}
      title="Your merged PDF is ready"
      backLabel="Change files or order"
      onStartOver={() => {
        list.clear();
        runner.reset();
        setName("merged.pdf");
      }}
    />
  );
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;

  const content = (
    <FileList list={list} describe={(info) => plural(info.pages, "page")} summary={plural(items.reduce((sum, item) => sum + (item.info?.pages ?? 0), 0), "page")}>
      <LossNotice infos={items.map((item) => item.info)} />
      {view}
      <ActionBar>
        <div className="sm:flex-1">
          <Input label="Name of the new file" value={name} onChange={(event) => setName(event.target.value)} maxLength={120} />
        </div>
        <Button size="lg" onClick={merge} disabled={items.length < 2 || !ready}>
          {items.length < 2 ? "Add another file to merge" : !ready && !broken ? "Reading files" : `Merge ${items.length} files`}
        </Button>
      </ActionBar>
    </FileList>
  );
  return items.length ? <Panel>{content}</Panel> : content;
}
