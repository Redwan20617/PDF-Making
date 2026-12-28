"use client";
import { ArrowLeft, ArrowRight, Check, Copy, FilePlus, Plus, RotateCcw, RotateCw, Trash2, Undo2, type LucideIcon } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/modal";
import { moveItem, SortableArea, useSortableItem } from "@/components/ui/sortable";
import { plural } from "@/lib/format";
import { keepsEveryPage } from "@/lib/pages";
import type { PdfInfo } from "@/lib/pdf/document";
import type { Thumbnails } from "@/lib/pdf/preview";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob } from "./job";
import { LEFTOVERS, LossNotice } from "./loss-notice";
import { GRID, PagePicture, tileClass } from "./page-grid";

/** A file whose pages can be arranged. Images are turned into one-page PDFs first. */
export type Source = { id: number; name: string; file: File; info: PdfInfo; thumbnails?: Thumbnails };
type Tile = { id: number; source?: Source; page: number | null; turn: number };

type Props = {
  sources: Source[];
  outputName: string;
  reversed?: boolean;
  allSelected?: boolean;
  /** Allows saving before anything has been moved. */
  merging?: boolean;
  /** Reads more files and returns the ones that work. Their pages go after the selected page, or at the end. */
  onAdd?: (files: File[]) => Promise<Source[]>;
  accept?: string;
  /** Leaves without saving. */
  onBack?: () => void;
  onStartOver: () => void;
  /** Shown above the pages. */
  children?: ReactNode;
};

/** Pages of one or more files in a grid: move, rotate, copy, delete, add and undo. */
export function PageEditor({ sources, outputName, reversed, allSelected, merging, onAdd, accept, onBack, onStartOver, children }: Props) {
  const runner = useJob();
  const picker = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const nextId = useRef(sources.reduce((sum, { info }) => sum + info.pages, 0) + 1);
  // Every version of the arrangement, so each change can be undone.
  const [history, setHistory] = useState<Tile[][]>(() => {
    let id = 1;
    const tiles = sources.flatMap((source) => Array.from({ length: source.info.pages }, (_, page): Tile => ({ id: id++, source, page, turn: 0 })));
    return [reversed ? tiles.reverse() : tiles];
  });
  const [selected, setSelected] = useState(() => new Set(allSelected ? history[0].map(({ id }) => id) : []));

  const tiles = history.at(-1)!;
  const change = (next: Tile[]) => setHistory((all) => [...all, next]);
  const isSelected = (tile: Tile) => selected.has(tile.id);
  const count = tiles.filter(isSelected).length;
  const first = tiles.slice(0, count).every(isSelected); // nothing left to move past. True for no page and for all of them too
  const last = tiles.slice(tiles.length - count).every(isSelected);
  const several = sources.length > 1;

  const turn = (by: number) => change(tiles.map((tile) => (isSelected(tile) && tile.page !== null ? { ...tile, turn: tile.turn + by } : tile)));
  const shift = (by: 1 | -1) => {
    const next = by === 1 ? [...tiles].reverse() : [...tiles];
    for (let i = 1; i < next.length; i++) if (isSelected(next[i]) && !isSelected(next[i - 1])) [next[i - 1], next[i]] = [next[i], next[i - 1]];
    change(by === 1 ? next.reverse() : next);
  };
  const duplicate = () => change(tiles.flatMap((tile) => (isSelected(tile) ? [tile, { ...tile, id: nextId.current++ }] : [tile])));
  const insert = (added: Tile[]) =>
    setHistory((all) => {
      const now = all.at(-1)!;
      const after = now.findLastIndex(isSelected);
      return [...all, now.toSpliced(after < 0 ? now.length : after + 1, 0, ...added)];
    });

  async function addFiles(files: File[]) {
    if (!onAdd || !files.length) return;
    setAdding(true);
    const added = (await onAdd(files)).flatMap((source) => Array.from({ length: source.info.pages }, (_, page): Tile => ({ id: nextId.current++, source, page, turn: 0 })));
    setAdding(false);
    if (!added.length) return;
    insert(added);
    setSelected(new Set(added.map(({ id }) => id))); // ready to move, rotate or delete
  }

  const plan = tiles.map(({ source, page, turn: turned }) => ({ file: source && sources.findIndex(({ id }) => id === source.id), page, turn: ((turned % 360) + 360) % 360 }));
  const used = sources.filter((_, index) => plan.some(({ file }) => file === index));
  const complete = used.length === 1 && keepsEveryPage(plan, used[0].info.pages);
  const unchanged = complete && plan.every(({ page, turn: turned }, index) => page === index && !turned);

  const save = () =>
    runner.run(async (options) => {
      const { mergePdfs } = await import("@/lib/pdf/merge");
      const { blob, pages, leftovers } = await mergePdfs(sources.map(({ file }) => file), options, plan);
      return { outputs: [{ name: outputName, blob, detail: plural(pages, "page") }], note: leftovers ? LEFTOVERS : undefined };
    });

  const view = <JobView runner={runner} title={merging ? "Your merged PDF is ready" : "Your new PDF is ready"} backLabel="Keep arranging" onStartOver={onStartOver} />;
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;

  const actions: { name: string; icon: LucideIcon; run: () => void; off: boolean }[] = [
    { name: "Rotate left", icon: RotateCcw, run: () => turn(-90), off: !count },
    { name: "Rotate right", icon: RotateCw, run: () => turn(90), off: !count },
    { name: "Move earlier", icon: ArrowLeft, run: () => shift(-1), off: first },
    { name: "Move later", icon: ArrowRight, run: () => shift(1), off: last },
    { name: "Duplicate", icon: Copy, run: duplicate, off: !count },
    { name: "Add blank", icon: FilePlus, run: () => insert([{ id: nextId.current++, page: null, turn: 0 }]), off: false },
    { name: "Delete", icon: Trash2, run: () => change(tiles.filter((tile) => !isSelected(tile))), off: !count || count === tiles.length },
    { name: "Undo", icon: Undo2, run: () => setHistory((all) => all.slice(0, -1)), off: history.length === 1 },
  ];
  return (
    <Panel
      onDragOver={(event) => onAdd && event.dataTransfer.types.includes("Files") && event.preventDefault()}
      onDrop={(event) => {
        if (!onAdd || !event.dataTransfer.files.length) return;
        event.preventDefault();
        void addFiles([...event.dataTransfer.files]);
      }}
    >
      {children}
      <p className="text-sm text-muted">
        Select pages to rotate, copy or delete them. Drag a page to move it; on a phone, hold it first.
        {onAdd && " New pages go after the selected page, or at the end."}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium" aria-live="polite">
          {plural(tiles.length, "page")}
          {count > 0 && ` · ${count} selected`}
          {!merging && unchanged && " · Nothing to save yet"}
        </p>
        <div className="flex flex-wrap gap-2">
          {onBack && (
            <Button variant="ghost" onClick={() => (history.length > 1 ? setLeaving(true) : onBack())}>
              Back to files
            </Button>
          )}
          <Button variant="secondary" onClick={() => setSelected(new Set(count ? [] : tiles.map(({ id }) => id)))}>
            {count ? "Clear selection" : "Select all"}
          </Button>
          {onAdd && (
            <>
              <Button variant="secondary" disabled={adding} onClick={() => picker.current?.click()}>
                <Plus className="size-4" aria-hidden />
                {adding ? "Reading files" : "Add pages"}
              </Button>
              <input
                ref={picker}
                type="file"
                multiple
                hidden
                accept={accept}
                aria-label="Add pages"
                onChange={(event) => {
                  const files = [...(event.target.files ?? [])];
                  event.target.value = "";
                  void addFiles(files);
                }}
              />
            </>
          )}
        </div>
      </div>
      {!complete && <LossNotice infos={used.map(({ info }) => info)} />}
      <SortableArea ids={tiles.map(({ id }) => id)} layout="grid" onMove={(from, to) => change(moveItem(tiles, from, to))}>
        <ol aria-label="Pages" className={GRID}>
          {tiles.map((tile, index) => (
            <PageTile
              key={tile.id}
              tile={tile}
              place={index + 1}
              several={several}
              selected={isSelected(tile)}
              onSelect={() =>
                setSelected((all) => {
                  const next = new Set(all);
                  if (!next.delete(tile.id)) next.add(tile.id);
                  return next;
                })
              }
            />
          ))}
        </ol>
      </SortableArea>
      {view}
      <ActionBar>
        <div role="group" aria-label="Page actions" className="-mx-2 grid grid-cols-4 sm:flex sm:flex-wrap">
          {actions.map(({ name, icon: Icon, run, off }) => (
            <button
              key={name}
              type="button"
              onClick={run}
              disabled={off}
              className="flex min-h-11 flex-col items-center justify-center gap-1 rounded-control px-1 text-xs font-medium text-muted transition-colors duration-150 hover:bg-brand-50 hover:text-brand-700 disabled:pointer-events-none disabled:opacity-45 sm:min-h-10 sm:flex-row sm:gap-1.5 sm:px-2.5 sm:text-sm"
            >
              <Icon className="size-4" aria-hidden />
              {name}
            </button>
          ))}
        </div>
        <Button size="lg" onClick={save} disabled={adding || (!merging && unchanged)}>
          {merging ? "Merge pages" : "Save PDF"}
        </Button>
      </ActionBar>
      <ConfirmDialog open={leaving} onClose={() => setLeaving(false)} title="Go back to the files?" confirmLabel="Go back" onConfirm={() => onBack?.()}>
        The changes you made to the pages will be lost. Your files stay in the list.
      </ConfirmDialog>
    </Panel>
  );
}

type TileProps = { tile: Tile; place: number; several: boolean; selected: boolean; onSelect: () => void };

function PageTile({ tile: { id, source, page, turn }, place, several, selected, onSelect }: TileProps) {
  const { handle, ...item } = useSortableItem(id);
  const name = page === null ? "Blank" : `Page ${page + 1}`;
  const from = several ? source?.name : undefined;
  return (
    <li {...item}>
      <button
        type="button"
        {...handle}
        title={from}
        aria-pressed={selected}
        aria-label={`${from ? `${from}, ` : ""}${name}, position ${place}`}
        onClick={onSelect}
        className={`cursor-grab touch-manipulation [-webkit-touch-callout:none] active:cursor-grabbing ${tileClass(selected ? "brand" : "plain")}`}
      >
        {page === null ? <span className="aspect-square rounded border border-dashed border-line-strong" /> : <PagePicture page={page} turn={turn} thumbnails={source?.thumbnails} />}
        <span className="truncate">{name}</span>
        {from && <span className="-mt-1 truncate text-xs text-muted">{from}</span>}
        {selected && (
          <span className="absolute top-2.5 right-2.5 grid size-6 place-items-center rounded-full bg-brand-600 text-white">
            <Check className="size-3.5" aria-hidden />
          </span>
        )}
      </button>
    </li>
  );
}
