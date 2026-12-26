"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { toast } from "@/components/ui/toast";
import { baseName, plural } from "@/lib/format";
import { LIMITS } from "@/lib/limits";
import type { PdfInfo } from "@/lib/pdf/document";
import type { Thumbnails } from "@/lib/pdf/preview";
import { FileList, useFileList, type Item, type Kind } from "./file-list";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob } from "./job";
import { LossNotice } from "./loss-notice";
import { PageEditor, type Source } from "./page-editor";

/** What can be merged. `pdf` is the file itself, or the page made from an image. */
type Part = PdfInfo & { pdf: File; image: boolean };

const isPdf = (file: File) => file.type === "application/pdf" || /\.pdf$/i.test(file.name);
const PARTS: Kind<Part> = {
  name: "PDFs, JPG and PNG images",
  accept: ".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png",
  matches: (file) => isPdf(file) || /^image\/(jpeg|png)$/.test(file.type) || /\.(jpe?g|png)$/i.test(file.name),
  max: LIMITS.mergeFiles,
  async read(file) {
    const { inspectPdf } = await import("@/lib/pdf/document");
    if (isPdf(file)) return { ...(await inspectPdf(file)), pdf: file, image: false };
    const { imagesToPdf } = await import("@/lib/pdf/from-images");
    const { blob } = await imagesToPdf([file], { size: "a4", margin: 0 });
    return { pages: 1, hasForm: false, hasBookmarks: false, pdf: new File([blob], file.name), image: true };
  },
  picture: async (_, { pdf }) => (await import("@/lib/pdf/preview")).drawFirstPage(pdf),
};

const outputName = (typed: string) => `${typed.trim().replace(/\.pdf$/i, "").replace(/[\\/:*?"<>|]/g, "-") || "merged"}.pdf`;

/** Opens a file for drawing only when one of its pages comes into view, because there can be 50 of them. */
function openLater(file: File): Thumbnails {
  let opened: Promise<Thumbnails> | undefined;
  return {
    get: async (index) => {
      opened ??= import("@/lib/pdf/preview").then(({ openThumbnails }) => openThumbnails(file));
      return (await opened.catch(() => undefined))?.get(index);
    },
    close() {
      void opened?.then(({ close }) => close(), () => undefined);
      opened = undefined;
    },
  };
}

/** With `pagesFirst`, the visitor starts at the pages instead of the list of files. */
export function MergeTool({ pagesFirst }: { pagesFirst?: boolean }) {
  const list = useFileList(PARTS);
  const runner = useJob();
  const [name, setName] = useState("merged.pdf");
  const [arranging, setArranging] = useState(false);
  const { items, broken, ready } = list;

  function startOver() {
    list.clear();
    runner.reset();
    setName("merged.pdf");
    setArranging(false);
  }
  const nameField = <Input label="Name of the new file" value={name} onChange={(event) => setName(event.target.value)} maxLength={120} />;

  if (pagesFirst && ready && !arranging) setArranging(true);
  if (arranging) {
    return pagesFirst ? (
      <Pages list={list} outputName={`${baseName(items[0].file.name)}-with-pages.pdf`} onStartOver={startOver} />
    ) : (
      <Pages list={list} merging outputName={outputName(name)} onBack={() => setArranging(false)} onStartOver={startOver}>
        {nameField}
      </Pages>
    );
  }

  const merge = () =>
    runner.run(async (options) => {
      const { mergePdfs } = await import("@/lib/pdf/merge");
      const { blob, pages } = await mergePdfs(items.map(({ info }) => info!.pdf), options);
      return { outputs: [{ name: outputName(name), blob, detail: `${plural(pages, "page")} from ${plural(items.length, "file")}` }] };
    });

  const view = <JobView runner={runner} title="Your merged PDF is ready" backLabel="Change files or order" onStartOver={startOver} />;
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;

  const content = (
    <FileList
      list={list}
      describe={({ pages, image }) => (image ? "Image on an A4 page" : plural(pages, "page"))}
      summary={plural(items.reduce((sum, item) => sum + (item.info?.pages ?? 0), 0), "page")}
    >
      <LossNotice infos={items.map((item) => item.info)} />
      {view}
      {!pagesFirst && (
        <>
          {nameField}
          <ActionBar>
            <Button variant="secondary" size="lg" onClick={() => setArranging(true)} disabled={!ready}>
              Arrange pages
            </Button>
            <Button size="lg" onClick={merge} disabled={items.length < 2 || !ready}>
              {items.length < 2 ? "Add another file to merge" : !ready && !broken ? "Reading files" : `Merge ${items.length} files`}
            </Button>
          </ActionBar>
        </>
      )}
    </FileList>
  );
  return items.length ? <Panel>{content}</Panel> : content;
}

type PagesProps = Omit<Parameters<typeof PageEditor>[0], "sources" | "onAdd"> & { list: ReturnType<typeof useFileList<Part>> };

/** Every page of the files in the list, to arrange one by one. */
function Pages({ list, ...props }: PagesProps) {
  const [pictures] = useState(() => new Map<number, Thumbnails>());
  useEffect(() => () => pictures.forEach(({ close }) => close()), [pictures]);

  const toSource = ({ id, file, info }: Item<Part>): Source => {
    if (!pictures.has(id)) pictures.set(id, openLater(info!.pdf));
    return { id, name: file.name, file: info!.pdf, info: info!, thumbnails: pictures.get(id) };
  };
  async function add(files: File[]) {
    const added = await list.add(files);
    for (const { id, file, error } of added) {
      if (!error) continue;
      toast(`${file.name} wasn't added. ${error}`, "error");
      list.remove(id);
    }
    return added.filter(({ info }) => info).map(toSource);
  }
  return <PageEditor {...props} sources={list.items.filter(({ info }) => info).map(toSource)} accept={list.kind.accept} onAdd={add} />;
}
