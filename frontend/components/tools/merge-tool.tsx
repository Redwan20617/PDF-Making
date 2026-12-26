"use client";
import { Download, ExternalLink, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { Dropzone } from "@/components/ui/dropzone";
import { Input } from "@/components/ui/field";
import { FileRow } from "@/components/ui/file-row";
import { ConfirmDialog } from "@/components/ui/modal";
import { Notice } from "@/components/ui/notice";
import { Progress } from "@/components/ui/progress";
import { StatePanel } from "@/components/ui/state-panel";
import { toast } from "@/components/ui/toast";
import { formatBytes, plural } from "@/lib/format";
import { takeHandedOff } from "@/lib/handoff";
import { MERGE_LIMITS } from "@/lib/limits";
import type { PdfInfo } from "@/lib/pdf/document";
import type { MergeProgress } from "@/lib/pdf/merge";

type Item = { id: number; file: File; info?: PdfInfo; error?: string; thumbnail?: string };
type Result = { url: string; name: string; size: number; pages: number; files: number; thumbnail?: string };
type Job = { state: "idle" } | { state: "working"; progress?: MergeProgress } | { state: "done"; result: Result } | { state: "failed"; message: string };

const isPdf = (file: File) => file.type === "application/pdf" || /\.pdf$/i.test(file.name);
const outputName = (typed: string) => `${typed.trim().replace(/\.pdf$/i, "").replace(/[\\/:*?"<>|]/g, "-") || "merged"}.pdf`;

let nextId = 0;

export function MergeTool() {
  const [items, setItems] = useState<Item[]>([]);
  const [job, setJob] = useState<Job>({ state: "idle" });
  const [name, setName] = useState("merged.pdf");
  const [dragging, setDragging] = useState<number>();
  const [confirmClear, setConfirmClear] = useState(false);
  const reading = useRef(Promise.resolve());
  const drawing = useRef(Promise.resolve());
  const abort = useRef<AbortController>(undefined);
  const picker = useRef<HTMLInputElement>(null);

  const patch = (id: number, change: Partial<Item>) => setItems((all) => all.map((item) => (item.id === id ? { ...item, ...change } : item)));

  async function read({ id, file }: Item) {
    try {
      const { inspectPdf } = await import("@/lib/pdf/document");
      patch(id, { info: await inspectPdf(file) });
    } catch (error) {
      patch(id, { error: await explain(error, "This file couldn't be read. Remove it and try again.") });
      return;
    }
    // Previews follow in their own queue, so they never hold up the Merge button.
    drawing.current = drawing.current.then(async () => patch(id, { thumbnail: await preview(file) }));
  }

  function add(files: File[]) {
    const pdfs = files.filter(isPdf);
    if (pdfs.length < files.length) toast(`${plural(files.length - pdfs.length, "file")} skipped. Only PDFs can be merged.`, "warning");

    let total = items.reduce((sum, item) => sum + item.file.size, 0);
    const added: Item[] = [];
    for (const file of pdfs) {
      if (items.length + added.length >= MERGE_LIMITS.files || total + file.size > MERGE_LIMITS.totalBytes) continue;
      total += file.size;
      added.push({ id: nextId++, file });
    }
    if (added.length < pdfs.length) {
      toast(`${plural(pdfs.length - added.length, "file")} not added. The limit is ${MERGE_LIMITS.files} files and ${formatBytes(MERGE_LIMITS.totalBytes)} in total.`, "warning");
    }
    setItems((all) => [...all, ...added]);
    setJob({ state: "idle" });
    // One at a time, so a large batch doesn't fill the device's memory.
    for (const item of added) reading.current = reading.current.then(() => read(item));
  }

  // Files dropped on the homepage arrive here.
  const addRef = useRef(add);
  useEffect(() => {
    const files = takeHandedOff();
    if (files.length) addRef.current(files);
    return () => abort.current?.abort();
  }, []);

  const resultUrl = job.state === "done" ? job.result.url : undefined;
  useEffect(() => () => void (resultUrl && URL.revokeObjectURL(resultUrl)), [resultUrl]);

  function move(id: number, to: number) {
    setItems((all) => {
      const next = all.filter((item) => item.id !== id);
      next.splice(to, 0, all.find((item) => item.id === id)!);
      return next;
    });
  }

  async function merge() {
    const controller = new AbortController();
    abort.current = controller;
    setJob({ state: "working" });
    try {
      const { mergePdfs } = await import("@/lib/pdf/merge");
      const { blob, pages } = await mergePdfs(
        items.map((item) => item.file),
        { signal: controller.signal, onProgress: (progress) => setJob({ state: "working", progress }) },
      );
      const thumbnail = await preview(blob, 280);
      controller.signal.throwIfAborted();
      setJob({ state: "done", result: { url: URL.createObjectURL(blob), name: outputName(name), size: blob.size, pages, files: items.length, thumbnail } });
    } catch (error) {
      if (controller.signal.aborted) return setJob({ state: "idle" });
      setJob({ state: "failed", message: await explain(error, "The merge didn't finish. Your device may have run out of memory. Try fewer or smaller files.") });
    }
  }

  function clear() {
    setItems([]);
    setJob({ state: "idle" });
    setName("merged.pdf");
  }

  if (items.length === 0) {
    return (
      <Dropzone
        title="Drop your PDFs here"
        buttonLabel="Choose PDF files"
        accept=".pdf,application/pdf"
        onFiles={add}
        hint={`Up to ${MERGE_LIMITS.files} files, ${formatBytes(MERGE_LIMITS.totalBytes)} in total. They stay on your device.`}
      />
    );
  }

  if (job.state === "done") {
    const { result } = job;
    return (
      <Panel>
        <StatePanel state="success" title="Your merged PDF is ready">
          {result.thumbnail && <img src={result.thumbnail} alt="First page of the merged PDF" className="max-h-56 rounded border border-line" />}
          <p className="break-all">
            <strong className="font-medium text-ink">{result.name}</strong>
            <br />
            {plural(result.pages, "page")} from {plural(result.files, "file")} · {formatBytes(result.size)}
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <a href={result.url} download={result.name} className={buttonClass({ size: "lg" })}>
              <Download className="size-5" aria-hidden />
              Download PDF
            </a>
            <a href={result.url} target="_blank" rel="noopener" className={buttonClass({ variant: "secondary", size: "lg" })}>
              <ExternalLink className="size-4" aria-hidden />
              Open
            </a>
          </div>
          <div className="flex flex-wrap justify-center">
            <Button variant="ghost" onClick={() => setJob({ state: "idle" })}>
              Change files or order
            </Button>
            <Button variant="ghost" onClick={clear}>
              Merge other files
            </Button>
          </div>
        </StatePanel>
      </Panel>
    );
  }

  if (job.state === "working") {
    const { progress } = job;
    return (
      <Panel>
        <div className="grid gap-6 px-2 py-10 sm:px-10">
          <Progress label={progress?.label ?? "Starting"} value={progress?.step} max={progress?.steps} />
          <Button variant="secondary" className="justify-self-center" onClick={() => abort.current?.abort()}>
            Cancel
          </Button>
        </div>
      </Panel>
    );
  }

  const broken = items.filter((item) => item.error).length;
  const unread = items.some((item) => !item.info && !item.error);
  const pages = items.reduce((sum, item) => sum + (item.info?.pages ?? 0), 0);
  const losing = [items.some((item) => item.info?.hasBookmarks) && "bookmarks", items.some((item) => item.info?.hasForm) && "fillable form fields"].filter(Boolean);

  return (
    <Panel
      onDragOver={(event) => event.dataTransfer.types.includes("Files") && event.preventDefault()}
      onDrop={(event) => {
        if (!event.dataTransfer.files.length) return;
        event.preventDefault();
        add([...event.dataTransfer.files]);
      }}
    >
      <div className="grid gap-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted" aria-live="polite">
            {plural(items.length, "file")} · {plural(pages, "page")} · {formatBytes(items.reduce((sum, item) => sum + item.file.size, 0))}
          </p>
          <div className="flex gap-2">
            <Button variant="ghost" onClick={() => setConfirmClear(true)}>
              Remove all
            </Button>
            <Button variant="secondary" onClick={() => picker.current?.click()}>
              <Plus className="size-4" aria-hidden />
              Add files
            </Button>
            <input
              ref={picker}
              type="file"
              multiple
              hidden
              accept=".pdf,application/pdf"
              aria-label="Add files"
              onChange={(event) => {
                const files = [...(event.target.files ?? [])];
                event.target.value = "";
                add(files);
              }}
            />
          </div>
        </div>

        <ol className="grid gap-2">
          {items.map((item, index) => (
            <FileRow
              key={item.id}
              file={item.file}
              detail={item.info ? plural(item.info.pages, "page") : "Reading"}
              error={item.error}
              thumbnail={item.thumbnail}
              className={dragging === item.id ? "opacity-50" : ""}
              draggable
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = "move";
                setDragging(item.id);
              }}
              onDragOver={(event) => {
                if (dragging === undefined) return;
                event.preventDefault();
                if (dragging !== item.id) move(dragging, index);
              }}
              onDragEnd={() => setDragging(undefined)}
              onMoveUp={index > 0 ? () => move(item.id, index - 1) : undefined}
              onMoveDown={index < items.length - 1 ? () => move(item.id, index + 1) : undefined}
              onRemove={() => setItems((all) => all.filter((other) => other.id !== item.id))}
            />
          ))}
        </ol>

        {broken > 0 && <Notice tone="error">Remove {broken === 1 ? "the file" : `the ${broken} files`} marked in red to continue.</Notice>}
        {losing.length > 0 && <Notice tone="warning">Some of these files have {losing.join(" and ")}. The merged PDF won&apos;t keep them.</Notice>}
        {job.state === "failed" && <Notice tone="error">{job.message}</Notice>}

        <div className="grid items-end gap-4 border-t border-line pt-5 sm:grid-cols-[1fr_auto]">
          <Input label="Name of the new file" value={name} onChange={(event) => setName(event.target.value)} maxLength={120} />
          <Button size="lg" onClick={merge} disabled={items.length < 2 || broken > 0 || unread}>
            {items.length < 2 ? "Add another file to merge" : unread ? "Reading files" : `Merge ${items.length} files`}
          </Button>
        </div>
      </div>
      <ConfirmDialog open={confirmClear} onClose={() => setConfirmClear(false)} title="Remove all files?" confirmLabel="Remove all" onConfirm={clear}>
        This clears the list. The original files on your device aren&apos;t touched.
      </ConfirmDialog>
    </Panel>
  );
}

const Panel = (props: React.ComponentProps<"div">) => <div data-testid="merge-panel" className="rounded-card border border-line bg-surface p-4 shadow-card sm:p-6" {...props} />;

/** A missing preview never blocks the work, so failures just leave the picture out. */
async function preview(file: Blob, width?: number) {
  try {
    const { renderFirstPage } = await import("@/lib/pdf/thumbnail");
    return await renderFirstPage(file, width);
  } catch {
    return undefined;
  }
}

/** PdfError messages are written for the visitor. Anything else gets the general one. */
async function explain(error: unknown, fallback: string) {
  const { PdfError } = await import("@/lib/pdf/document").catch(() => ({ PdfError: undefined }));
  return PdfError && error instanceof PdfError ? error.message : fallback;
}
