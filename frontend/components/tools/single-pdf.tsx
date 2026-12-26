"use client";
import { FileText } from "lucide-react";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dropzone } from "@/components/ui/dropzone";
import { Notice } from "@/components/ui/notice";
import { StatePanel } from "@/components/ui/state-panel";
import { formatBytes, plural } from "@/lib/format";
import { LIMITS } from "@/lib/limits";
import type { PdfInfo } from "@/lib/pdf/document";
import { explain, PdfError } from "@/lib/pdf/error";
import type { Thumbnails } from "@/lib/pdf/preview";
import { Panel } from "./job";

/** An open PDF. `thumbnails` is missing when the pages can't be drawn, which never stops the work. */
export type OnePdf = { file: File; info: PdfInfo; thumbnails?: Thumbnails; close: () => void };
type State = { step: "choose"; error?: string } | { step: "reading"; name: string } | { step: "open"; id: number; pdf: OnePdf };

let nextId = 1;

async function open(file: File): Promise<Omit<OnePdf, "close">> {
  if (file.size > LIMITS.totalBytes) throw new PdfError(`${file.name} is larger than ${formatBytes(LIMITS.totalBytes)}, the most this tool can handle.`);
  const [{ inspectPdf }, { openThumbnails }] = await Promise.all([import("@/lib/pdf/document"), import("@/lib/pdf/preview")]);
  const info = await inspectPdf(file);
  return { file, info, thumbnails: await openThumbnails(file).catch(() => undefined) };
}

/** Lets the visitor choose one PDF, checks it, and hands it to a tool. A new file starts the tool afresh. */
export function SinglePdf({ children }: { children: (pdf: OnePdf) => ReactNode }) {
  const [state, setState] = useState<State>({ step: "choose" });
  const latest = useRef(0);
  useEffect(() => () => void (latest.current = -1), []);
  useEffect(() => (state.step === "open" ? state.pdf.thumbnails?.close : undefined), [state]);

  async function choose(files: File[]) {
    if (files.length > 1) return setState({ step: "choose", error: "This tool works on one PDF at a time." });
    const id = (latest.current = nextId++);
    setState({ step: "reading", name: files[0].name });
    try {
      const pdf = await open(files[0]);
      if (latest.current !== id) return pdf.thumbnails?.close();
      setState({ step: "open", id, pdf: { ...pdf, close: () => setState({ step: "choose" }) } });
    } catch (error) {
      if (latest.current === id) setState({ step: "choose", error: explain(error, "This file couldn't be read. Try again, or try another file.") });
    }
  }

  if (state.step === "reading") {
    return (
      <Panel>
        <StatePanel state="loading" title={`Reading ${state.name}`} />
      </Panel>
    );
  }
  if (state.step === "choose") {
    return (
      <div className="grid gap-4">
        {state.error && <Notice tone="error">{state.error}</Notice>}
        <Dropzone
          title="Drop your PDF here"
          buttonLabel="Choose a PDF"
          accept=".pdf,application/pdf"
          multiple={false}
          onFiles={choose}
          hint={`One PDF, up to ${formatBytes(LIMITS.totalBytes)}. It stays on your device.`}
        />
      </div>
    );
  }
  return <Fragment key={state.id}>{children(state.pdf)}</Fragment>;
}

/** Names the open file, with a way to swap it. */
export const FileBar = ({ pdf: { file, info, close }, children }: { pdf: OnePdf; children?: ReactNode }) => (
  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
    <FileText className="size-5 shrink-0 text-brand-600" aria-hidden />
    <div className="min-w-0 flex-1">
      <p className="truncate text-sm font-medium" title={file.name}>
        {file.name}
      </p>
      <p className="text-sm text-muted">
        {plural(info.pages, "page")} · {formatBytes(file.size)}
      </p>
    </div>
    <Button variant="ghost" onClick={close}>
      Change file
    </Button>
    {children}
  </div>
);
