"use client";
import { baseName } from "@/lib/format";
import { PageEditor } from "./page-editor";
import { FileBar, SinglePdf } from "./single-pdf";

type Options = {
  /** Added to the new file's name. */
  suffix: string;
  /** Start with the last page first. */
  reversed?: boolean;
  /** Start with every page selected, ready to rotate. */
  allSelected?: boolean;
};

export const OrganizeTool = ({ suffix, ...start }: Options) => (
  <SinglePdf>
    {(pdf) => (
      <PageEditor
        {...start}
        sources={[{ id: 0, name: pdf.file.name, file: pdf.file, info: pdf.info, thumbnails: pdf.thumbnails }]}
        outputName={`${baseName(pdf.file.name)}-${suffix}.pdf`}
        onStartOver={pdf.close}
      >
        <FileBar pdf={pdf} />
      </PageEditor>
    )}
  </SinglePdf>
);
