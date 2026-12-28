"use client";
import { Download, ExternalLink } from "lucide-react";
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { Progress } from "@/components/ui/progress";
import { StatePanel } from "@/components/ui/state-panel";
import { formatBytes, plural } from "@/lib/format";
import type { WorkOptions, WorkProgress } from "@/lib/pdf/document";
import { explain } from "@/lib/pdf/error";

export type Output = { name: string; blob: Blob; detail?: string };
type Work = (options: Required<WorkOptions>) => Promise<{ outputs: Output[]; note?: ReactNode }>;
type Link = { name: string; url: string; size: number; detail?: string };
type Job =
  | { state: "idle" }
  | { state: "working"; progress?: WorkProgress }
  | { state: "failed"; message: string }
  | { state: "done"; files: Link[]; archive?: Link; picture?: string; note?: ReactNode };

const KINDS: Record<string, string> = { pdf: "PDF", docx: "Word file", xlsx: "Excel file", pptx: "PowerPoint file", txt: "text file", csv: "CSV file", md: "Markdown file", html: "web page", json: "JSON file", epub: "e-book" };
const kindOf = (name: string) => KINDS[name.split(".").pop()!] ?? "image";
const opensInBrowser = (name: string) => ["PDF", "image"].includes(kindOf(name));

const toLink = ({ name, blob, detail }: Output): Link => ({ name, detail, size: blob.size, url: URL.createObjectURL(blob) });

/** Runs one piece of work at a time, with real progress, cancelling, and downloads that are cleaned up afterwards. */
export function useJob() {
  const [job, setJob] = useState<Job>({ state: "idle" });
  const abort = useRef<AbortController>(undefined);
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    if (job.state !== "done") return;
    const links = [...job.files, ...(job.archive ? [job.archive] : [])];
    return () => links.forEach(({ url }) => URL.revokeObjectURL(url));
  }, [job]);

  async function run(work: Work, archiveName = "files.zip") {
    const controller = new AbortController();
    const { signal } = controller;
    abort.current = controller;
    setJob({ state: "working" });
    const awake = navigator.wakeLock?.request("screen").catch(() => undefined); // a phone that goes to sleep stops the work
    try {
      const { outputs, note } = await work({ signal, onProgress: (progress) => setJob({ state: "working", progress }) });
      let archive: Blob | undefined;
      if (outputs.length > 1) {
        setJob({ state: "working", progress: { step: outputs.length, steps: outputs.length + 1, label: `Packing ${outputs.length} files` } });
        archive = await (await import("@/lib/zip")).zip(outputs);
      }
      const picture = outputs.length === 1 ? await pictureOf(outputs[0].blob) : undefined;
      signal.throwIfAborted();
      setJob({ state: "done", files: outputs.map(toLink), archive: archive && toLink({ name: archiveName, blob: archive }), picture, note });
    } catch (error) {
      if (signal.aborted) return setJob({ state: "idle" });
      setJob({ state: "failed", message: explain(error, "This didn't finish. Your device may have run out of memory. Try fewer pages or smaller files.") });
    } finally {
      awake?.then((lock) => lock?.release());
    }
  }

  return { job, run, cancel: () => abort.current?.abort(), reset: () => setJob({ state: "idle" }) };
}

async function pictureOf(blob: Blob) {
  try {
    if (blob.type !== "application/pdf") return undefined;
    return await (await import("@/lib/pdf/preview")).drawFirstPage(blob, 280);
  } catch {
    return undefined; // a missing preview never blocks the download
  }
}

type ViewProps = { runner: ReturnType<typeof useJob>; title: string; backLabel: string; onStartOver?: () => void; /** Shown under a finished result. */ children?: ReactNode };

/** Shows running and finished work. While idle or failed it shows only the failure, above the tool's own controls. */
export function JobView({ runner: { job, cancel, reset }, title, backLabel, onStartOver, children }: ViewProps) {
  if (job.state === "idle") return null;
  if (job.state === "failed") return <Notice tone="error">{job.message}</Notice>;
  if (job.state === "working") {
    return (
      <div className="grid gap-6 px-2 py-10 sm:px-10">
        <Progress label={job.progress?.label ?? "Starting"} value={job.progress?.step} max={job.progress?.steps} />
        <Button variant="secondary" className="justify-self-center" onClick={cancel}>
          Cancel
        </Button>
      </div>
    );
  }

  const { files, archive, picture, note } = job;
  const main = archive ?? files[0];
  return (
    <>
      <StatePanel state="success" title={title}>
        {picture && !children && <img src={picture} alt="First page of the new PDF" className="max-h-56 rounded border border-line" />}
        <p className="break-all">
          <strong className="font-medium text-ink">{main.name}</strong>
          <br />
          {[archive ? plural(files.length, "file") : main.detail, formatBytes(main.size)].filter(Boolean).join(" · ")}
        </p>
        {note && <Notice>{note}</Notice>}
        <div className="flex flex-wrap justify-center gap-2">
          <a href={main.url} download={main.name} className={buttonClass({ size: "lg" })}>
            <Download className="size-5" aria-hidden />
            {archive ? `Download all ${files.length} files (ZIP)` : `Download ${kindOf(main.name)}`}
          </a>
          {!archive && opensInBrowser(main.name) && (
            <a href={main.url} target="_blank" rel="noopener" className={buttonClass({ variant: "secondary", size: "lg" })}>
              <ExternalLink className="size-4" aria-hidden />
              Open
            </a>
          )}
        </div>
        {archive && (
          <ul aria-label="Files" tabIndex={0} className="max-h-64 w-full divide-y divide-line overflow-y-auto rounded-control border border-line text-left">
            {files.map((file) => (
              <li key={file.name}>
                <a href={file.url} download={file.name} className="flex min-h-11 items-center gap-3 px-3 py-2 hover:bg-brand-50">
                  {kindOf(file.name) === "image" && <img src={file.url} alt="" loading="lazy" decoding="async" className="size-12 shrink-0 rounded border border-line bg-white object-contain" />}
                  <span className="grid min-w-0 flex-1 items-center gap-x-3 sm:grid-cols-[1fr_auto]">
                    <span className="break-all text-ink">{file.name}</span>
                    <span>{[file.detail, formatBytes(file.size)].filter(Boolean).join(" · ")}</span>
                  </span>
                  <Download className="size-4 shrink-0" aria-hidden />
                </a>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap justify-center">
          <Button variant="ghost" onClick={reset}>
            {backLabel}
          </Button>
          {onStartOver && (
            <Button variant="ghost" onClick={onStartOver}>
              Start over
            </Button>
          )}
        </div>
      </StatePanel>
      {children}
    </>
  );
}

export const isBusyOrDone = ({ job }: ReturnType<typeof useJob>) => job.state === "working" || job.state === "done";

export const Panel = (props: ComponentProps<"div">) => <div className="grid gap-5 rounded-card border border-line bg-surface p-4 shadow-card sm:p-6" {...props} />;

/** Stays in reach at the bottom of the screen while a long list of pages scrolls. */
export const ActionBar = (props: ComponentProps<"div">) => (
  <div className="sticky bottom-0 z-10 -mx-4 -mb-4 grid items-end gap-4 rounded-b-card border-t border-line bg-surface p-4 sm:-mx-6 sm:-mb-6 sm:flex sm:justify-between sm:px-6" {...props} />
);
