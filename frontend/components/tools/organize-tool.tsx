"use client";
import { ArrowLeft, ArrowRight, Check, Copy, FilePlus, RotateCcw, RotateCw, Trash2, Undo2, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { moveItem, SortableArea, useSortableItem } from "@/components/ui/sortable";
import { baseName, plural } from "@/lib/format";
import { keepsEveryPage } from "@/lib/pages";
import type { Thumbnails } from "@/lib/pdf/preview";
import { ActionBar, isBusyOrDone, JobView, Panel, useJob } from "./job";
import { LEFTOVERS, LossNotice } from "./loss-notice";
import { GRID, PagePicture, tileClass } from "./page-grid";
import { FileBar, SinglePdf, type OnePdf } from "./single-pdf";

type Tile = { id: number; page: number | null; turn: number };
type Options = {
  /** Added to the new file's name. */
  suffix: string;
  /** Start with the last page first. */
  reversed?: boolean;
  /** Start with every page selected, ready to rotate. */
  allSelected?: boolean;
};

export const OrganizeTool = (options: Options) => <SinglePdf>{(pdf) => <Organize pdf={pdf} {...options} />}</SinglePdf>;

function Organize({ pdf, suffix, reversed, allSelected }: Options & { pdf: OnePdf }) {
  const { file, info, thumbnails } = pdf;
  const runner = useJob();
  // Every version of the arrangement, so each change can be undone.
  const [history, setHistory] = useState<Tile[][]>(() => {
    const tiles = Array.from({ length: info.pages }, (_, page) => ({ id: page + 1, page, turn: 0 }));
    return [reversed ? tiles.reverse() : tiles];
  });
  const [selected, setSelected] = useState(() => new Set(allSelected ? history[0].map(({ id }) => id) : []));

  const tiles = history.at(-1)!;
  const change = (next: Tile[]) => setHistory((all) => [...all, next]);
  const isSelected = (tile: Tile) => selected.has(tile.id);
  const count = tiles.filter(isSelected).length;
  const newId = () => Math.max(...history.flat().map(({ id }) => id)) + 1;

  const turn = (by: number) => change(tiles.map((tile) => (isSelected(tile) && tile.page !== null ? { ...tile, turn: tile.turn + by } : tile)));
  const shift = (by: 1 | -1) => {
    const next = by === 1 ? [...tiles].reverse() : [...tiles];
    for (let i = 1; i < next.length; i++) if (isSelected(next[i]) && !isSelected(next[i - 1])) [next[i - 1], next[i]] = [next[i], next[i - 1]];
    change(by === 1 ? next.reverse() : next);
  };
  const duplicate = () => {
    let id = newId();
    change(tiles.flatMap((tile) => (isSelected(tile) ? [tile, { ...tile, id: id++ }] : [tile])));
  };
  const addBlank = () => {
    const after = tiles.findLastIndex(isSelected);
    change(tiles.toSpliced(after < 0 ? tiles.length : after + 1, 0, { id: newId(), page: null, turn: 0 }));
  };

  const plan = tiles.map(({ page, turn: turned }) => ({ page, turn: ((turned % 360) + 360) % 360 }));
  const unchanged = plan.length === info.pages && plan.every(({ page, turn: turned }, index) => page === index && !turned);

  const save = () =>
    runner.run(async (options) => {
      const { arrangePages } = await import("@/lib/pdf/arrange");
      const { blob, pages, leftovers } = await arrangePages(file, plan, options);
      return { outputs: [{ name: `${baseName(file.name)}-${suffix}.pdf`, blob, detail: plural(pages, "page") }], note: leftovers ? LEFTOVERS : undefined };
    });

  const view = <JobView runner={runner} title="Your new PDF is ready" backLabel="Keep arranging" onStartOver={pdf.close} />;
  if (isBusyOrDone(runner)) return <Panel>{view}</Panel>;

  const actions: { name: string; icon: LucideIcon; run: () => void; off: boolean }[] = [
    { name: "Rotate left", icon: RotateCcw, run: () => turn(-90), off: !count },
    { name: "Rotate right", icon: RotateCw, run: () => turn(90), off: !count },
    { name: "Move earlier", icon: ArrowLeft, run: () => shift(-1), off: !count || count === tiles.length },
    { name: "Move later", icon: ArrowRight, run: () => shift(1), off: !count || count === tiles.length },
    { name: "Duplicate", icon: Copy, run: duplicate, off: !count },
    { name: "Add blank", icon: FilePlus, run: addBlank, off: false },
    { name: "Delete", icon: Trash2, run: () => change(tiles.filter((tile) => !isSelected(tile))), off: !count || count === tiles.length },
    { name: "Undo", icon: Undo2, run: () => setHistory((all) => all.slice(0, -1)), off: history.length === 1 },
  ];
  return (
    <Panel>
      <FileBar pdf={pdf} />
      <p className="text-sm text-muted">Select pages to rotate, copy or delete them. Drag a page to move it; on a phone, hold it first.</p>
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium" aria-live="polite">
          {plural(tiles.length, "page")}
          {count > 0 && ` · ${count} selected`}
        </p>
        <Button variant="secondary" onClick={() => setSelected(new Set(count ? [] : tiles.map(({ id }) => id)))}>
          {count ? "Clear selection" : "Select all"}
        </Button>
      </div>
      {!keepsEveryPage(plan, info.pages) && <LossNotice infos={[info]} />}
      <SortableArea ids={tiles.map(({ id }) => id)} layout="grid" onMove={(from, to) => change(moveItem(tiles, from, to))}>
        <ol aria-label="Pages" className={GRID}>
          {tiles.map((tile, index) => (
            <PageTile
              key={tile.id}
              tile={tile}
              place={index + 1}
              thumbnails={thumbnails}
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
        <Button size="lg" onClick={save} disabled={unchanged}>
          Save PDF
        </Button>
      </ActionBar>
    </Panel>
  );
}

type TileProps = { tile: Tile; place: number; thumbnails?: Thumbnails; selected: boolean; onSelect: () => void };

function PageTile({ tile: { id, page, turn }, place, thumbnails, selected, onSelect }: TileProps) {
  const { handle, ...item } = useSortableItem(id);
  const name = page === null ? "Blank" : `Page ${page + 1}`;
  return (
    <li {...item}>
      <button
        type="button"
        {...handle}
        aria-pressed={selected}
        aria-label={`${name}, position ${place}`}
        onClick={onSelect}
        className={`cursor-grab touch-manipulation [-webkit-touch-callout:none] active:cursor-grabbing ${tileClass(selected ? "brand" : "plain")}`}
      >
        {page === null ? <span className="aspect-square rounded border border-dashed border-line-strong" /> : <PagePicture page={page} turn={turn} thumbnails={thumbnails} />}
        <span className="truncate">{name}</span>
        {selected && (
          <span className="absolute top-2.5 right-2.5 grid size-6 place-items-center rounded-full bg-brand-600 text-white">
            <Check className="size-3.5" aria-hidden />
          </span>
        )}
      </button>
    </li>
  );
}
