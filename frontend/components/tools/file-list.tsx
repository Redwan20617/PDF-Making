"use client";
import { Plus } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dropzone } from "@/components/ui/dropzone";
import { FileRow } from "@/components/ui/file-row";
import { ConfirmDialog } from "@/components/ui/modal";
import { Notice } from "@/components/ui/notice";
import { moveItem, SortableArea } from "@/components/ui/sortable";
import { toast } from "@/components/ui/toast";
import { formatBytes, plural } from "@/lib/format";
import { takeHandedOff } from "@/lib/handoff";
import { LIMITS } from "@/lib/limits";
import { explain } from "@/lib/pdf/error";

export type Kind<Info> = {
  /** Plural, for messages: "PDFs". */
  name: string;
  accept: string;
  matches: (file: File) => boolean;
  max: number;
  /** The most that all files together can be, if less than the browser can handle. */
  maxBytes?: number;
  /** Checks one file. Throw a PdfError to reject it with a message. */
  read: (file: File) => Promise<Info>;
  picture?: (file: File, info: Info) => Promise<string>;
  /** What happens to the files, when they don't stay on the device. */
  place?: string;
  /** The order means nothing, so it can't be changed. */
  unordered?: boolean;
};
export type Item<Info> = { id: number; file: File; info?: Info; error?: string; thumbnail?: string };

let nextId = 1;

/** A list of files the visitor chose, in order. Keeps to the limits and checks each file as it arrives. */
export function useFileList<Info>(kind: Kind<Info>) {
  const [items, setItems] = useState<Item<Info>[]>([]);
  const reading = useRef(Promise.resolve());
  const drawing = useRef(Promise.resolve());
  const patch = (id: number, change: Partial<Item<Info>>) => setItems((all) => all.map((item) => (item.id === id ? { ...item, ...change } : item)));

  async function read(item: Item<Info>): Promise<Item<Info>> {
    const { id, file } = item;
    let info: Info;
    try {
      info = await kind.read(file);
    } catch (problem) {
      const error = explain(problem, "This file couldn't be read. Remove it and try again.");
      patch(id, { error });
      return { ...item, error };
    }
    patch(id, { info });
    // Pictures follow in their own queue, so they never hold up the main button.
    drawing.current = drawing.current.then(async () => patch(id, { thumbnail: await kind.picture?.(file, info).catch(() => undefined) }));
    return { ...item, info };
  }

  /** Resolves when the new files have been checked. */
  async function add(files: File[]) {
    const right = files.filter(kind.matches);
    if (right.length < files.length) toast(`${plural(files.length - right.length, "file")} skipped. Only ${kind.name} work here.`, "warning");

    let total = items.reduce((sum, item) => sum + item.file.size, 0);
    const added: Item<Info>[] = [];
    for (const file of right) {
      if (items.length + added.length >= kind.max || total + file.size > (kind.maxBytes ?? LIMITS.totalBytes)) continue;
      total += file.size;
      added.push({ id: nextId++, file });
    }
    if (added.length < right.length) {
      toast(`${plural(right.length - added.length, "file")} not added. The limit is ${kind.max} files and ${formatBytes(kind.maxBytes ?? LIMITS.totalBytes)} in total.`, "warning");
    }
    setItems((all) => [...all, ...added]);
    // One at a time, so a large batch doesn't fill the device's memory.
    return Promise.all(
      added.map((item) => {
        const result = reading.current.then(() => read(item));
        reading.current = result.then(() => undefined);
        return result;
      }),
    );
  }

  // Files chosen on the homepage arrive here.
  const addRef = useRef(add);
  useEffect(() => {
    const files = takeHandedOff();
    if (files.length) void addRef.current(files);
  }, []);

  return {
    kind,
    items,
    add,
    move: (from: number, to: number) => setItems((all) => moveItem(all, from, to)),
    remove: (id: number) => setItems((all) => all.filter((item) => item.id !== id)),
    clear: () => setItems([]),
    broken: items.filter((item) => item.error).length,
    ready: items.length > 0 && items.every((item) => item.info),
  };
}

type Props<Info> = { list: ReturnType<typeof useFileList<Info>>; summary?: string; describe: (info: Info) => string; children: ReactNode };

export function FileList<Info>({ list, summary, describe, children }: Props<Info>) {
  const { kind, items, add, move, remove, clear, broken } = list;
  const picker = useRef<HTMLInputElement>(null);
  const [confirm, setConfirm] = useState(false);

  if (items.length === 0) {
    return (
      <Dropzone
        title={`Drop your ${kind.name} here`}
        buttonLabel="Choose files"
        accept={kind.accept}
        onFiles={add}
        hint={`Up to ${kind.max} files, ${formatBytes(kind.maxBytes ?? LIMITS.totalBytes)} in total. ${kind.place ?? "They stay on your device."}`}
      />
    );
  }
  return (
    <div
      className="grid gap-5"
      onDragOver={(event) => event.dataTransfer.types.includes("Files") && event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        if (event.dataTransfer.files.length) add([...event.dataTransfer.files]);
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted" aria-live="polite">
          {[plural(items.length, "file"), summary, formatBytes(items.reduce((sum, item) => sum + item.file.size, 0))].filter(Boolean).join(" · ")}
        </p>
        <div className="flex gap-2">
          <Button variant="ghost" onClick={() => setConfirm(true)}>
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
            accept={kind.accept}
            aria-label="Add files"
            onChange={(event) => {
              const files = [...(event.target.files ?? [])];
              event.target.value = "";
              if (files.length) add(files);
            }}
          />
        </div>
      </div>

      <SortableArea ids={items.map(({ id }) => id)} layout="list" onMove={move}>
        <ol className="grid gap-2">
          {items.map((item, index) => (
            <FileRow
              key={item.id}
              id={item.id}
              file={item.file}
              detail={item.info ? describe(item.info) : "Reading"}
              error={item.error}
              thumbnail={item.thumbnail}
              unordered={kind.unordered}
              onMoveUp={index > 0 ? () => move(index, index - 1) : undefined}
              onMoveDown={index < items.length - 1 ? () => move(index, index + 1) : undefined}
              onRemove={() => remove(item.id)}
            />
          ))}
        </ol>
      </SortableArea>

      {broken > 0 && <Notice tone="error">Remove {broken === 1 ? "the file" : `the ${broken} files`} marked in red to continue.</Notice>}
      {children}
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} title="Remove all files?" confirmLabel="Remove all" onConfirm={clear}>
        This clears the list. The original files on your device aren&apos;t touched.
      </ConfirmDialog>
    </div>
  );
}
