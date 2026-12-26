"use client";
import { ArrowDown, ArrowUp, FileText, GripVertical, Trash2 } from "lucide-react";
import { formatBytes } from "@/lib/format";
import { Button } from "./button";
import { useSortableItem } from "./sortable";

type Props = {
  id: number;
  file: File;
  detail: string;
  error?: string;
  thumbnail?: string;
  /** For lists whose order means nothing. */
  unordered?: boolean;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  onRemove: () => void;
};

/** One chosen file: preview, name, size, status and ordering controls. Belongs inside a SortableArea. */
export function FileRow({ id, file, detail, error, thumbnail, unordered, onMoveUp, onMoveDown, onRemove }: Props) {
  const { handle, ...item } = useSortableItem(id, unordered);
  return (
    <li className={`flex items-center gap-2 rounded-control border bg-surface p-2 sm:gap-3 ${error ? "border-danger-700" : "border-line"}`} {...item}>
      <span
        {...handle}
        title={unordered ? undefined : "Drag to reorder"}
        className={`flex items-center gap-2 sm:gap-3 ${unordered ? "" : "cursor-grab touch-manipulation select-none [-webkit-touch-callout:none] active:cursor-grabbing"}`}
      >
        {!unordered && <GripVertical className="size-4 shrink-0 text-muted" aria-hidden />}
        <span className="grid h-16 w-12 shrink-0 place-items-center overflow-hidden rounded border border-line bg-canvas text-muted">
          {thumbnail ? <img src={thumbnail} alt="" className="pointer-events-none size-full object-cover object-top" /> : <FileText className="size-5" aria-hidden />}
        </span>
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium" title={file.name}>
          {file.name}
        </p>
        <p className={`text-sm ${error ? "text-danger-700" : "text-muted"}`}>{error ?? `${detail} · ${formatBytes(file.size)}`}</p>
      </div>
      <div className="flex">
        {!unordered && (
          <>
            <Button variant="ghost" size="icon" onClick={onMoveUp} disabled={!onMoveUp} aria-label={`Move ${file.name} up`}>
              <ArrowUp className="size-4" aria-hidden />
            </Button>
            <Button variant="ghost" size="icon" onClick={onMoveDown} disabled={!onMoveDown} aria-label={`Move ${file.name} down`}>
              <ArrowDown className="size-4" aria-hidden />
            </Button>
          </>
        )}
        <Button variant="ghost" size="icon" onClick={onRemove} aria-label={`Remove ${file.name}`}>
          <Trash2 className="size-4" aria-hidden />
        </Button>
      </div>
    </li>
  );
}
