"use client";
import {
  AlignCenter, AlignCenterHorizontal, AlignCenterVertical, AlignEndHorizontal, AlignEndVertical, AlignJustify, AlignLeft, AlignRight, AlignStartHorizontal, AlignStartVertical, ArrowUpRight, Bold, BringToFront, CalendarDays, CaseUpper, Circle, Copy, CopyPlus, Highlighter, ImagePlus, ImageUp, Italic, MessageSquare, MessageSquarePlus, Minus, MousePointer2,
  Pencil, SendToBack, Shapes, Signature, Square, SquareDashedMousePointer, Strikethrough, TextCursorInput, Trash2, Type, Underline, type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, type ComponentProps } from "react";
import { isComment, isOwn, type Family, type Item, type Mark, type Shape, type Side } from "@/lib/editor";
import { FAMILIES, ROW } from "@/lib/type";
import type { Looks, Tool } from "./sheet-view";

export type ToolButton<T> = { tool: T; name: string; icon: LucideIcon; hint?: string };
/** The last ones do something right away. */
type Choice = Tool | "image" | "signature" | "initials" | "date";
const TOOLS: ToolButton<Choice>[] = [
  { tool: "select", name: "Select", icon: MousePointer2, hint: "Select something you added to move, change or delete it." },
  { tool: "edit", name: "Edit PDF", icon: TextCursorInput, hint: "Choose words or a picture of the PDF to change them." },
  { tool: "text", name: "Add text", icon: Type, hint: "Choose where the new text starts." },
  { tool: "image", name: "Image", icon: ImagePlus },
  { tool: "shape", name: "Shape", icon: Shapes, hint: "Drag on the page to draw it." },
  { tool: "draw", name: "Draw", icon: Pencil, hint: "Draw on the page." },
  { tool: "mark", name: "Highlight", icon: Highlighter, hint: "Drag over words to mark them. On a scan, drag a box." },
  { tool: "note", name: "Note", icon: MessageSquarePlus, hint: "Choose where the note goes." },
];
const named = (...tools: Choice[]) => tools.map((tool) => TOOLS.find((one) => one.tool === tool)!);
const SIGNING: ToolButton<Choice>[] = [
  { tool: "signature", name: "Signature", icon: Signature },
  { tool: "initials", name: "Initials", icon: CaseUpper },
  { tool: "date", name: "Date", icon: CalendarDays },
  ...named("text", "select"),
];
export const toolsFor = (annotating: boolean, signing: boolean) => (signing ? SIGNING : annotating ? named("select", "mark", "note", "draw", "shape") : TOOLS);

export const toggle = "inline-flex size-10 shrink-0 items-center justify-center rounded-control text-muted transition-[transform,background-color,color] duration-150 ease-out hover:bg-brand-50 hover:text-brand-700 active:scale-[0.97] aria-pressed:bg-brand-100 aria-pressed:text-brand-700 disabled:pointer-events-none disabled:opacity-45";

export const IconButton = ({ name, icon: Icon, className = "", ...props }: ComponentProps<"button"> & { name: string; icon: LucideIcon }) => (
  <button type="button" aria-label={name} title={name} className={`${toggle} ${className}`} {...props}>
    <Icon className="size-4.5" aria-hidden />
  </button>
);

/** The tools themselves. On a phone they're at the bottom, where thumbs are. */
export function ToolButtons<T extends string>({ tools, tool, onTool }: { tools: ToolButton<T>[]; tool: T; onTool: (tool: T) => void }) {
  return (
    <div role="toolbar" aria-label="Tools" className="flex shrink-0 items-center overflow-x-auto px-1 [scrollbar-width:none]">
      {tools.map(({ tool: one, name, icon: Icon, hint }) => (
        <button
          key={one}
          type="button"
          aria-pressed={hint ? one === tool : undefined} // without a hint it does something right away
          onClick={() => onTool(one)}
          className="flex h-14 min-w-16 grow shrink-0 flex-col items-center justify-center gap-1 rounded-control px-2 text-xs font-medium whitespace-nowrap text-muted transition-[transform,background-color,color] duration-150 ease-out hover:bg-brand-50 hover:text-brand-700 active:scale-[0.97] aria-pressed:bg-brand-100 aria-pressed:text-brand-700 sm:h-10 sm:flex-none sm:flex-row sm:gap-2 sm:px-3 sm:text-sm"
        >
          <Icon className="size-5 sm:size-4.5" aria-hidden />
          {name}
        </button>
      ))}
    </div>
  );
}

const COLORS = [["Black", "#000000"], ["Red", "#d92d20"], ["Blue", "#2447d8"], ["Green", "#067647"], ["Orange", "#e8650a"], ["White", "#ffffff"]];
const MARKER_COLORS = [["Yellow", "#ffe14d"], ["Green", "#8ef0a4"], ["Blue", "#8fd3ff"], ["Pink", "#ffa8d9"], ["Orange", "#ffbf66"]];

export function Colors({ label, value, onChange, colors = COLORS, none }: { label: string; value?: string; onChange: (color?: string) => void; colors?: string[][]; /** Offers no color at all. */ none?: boolean }) {
  const ring = "size-6 shrink-0 rounded-full border border-line-strong outline-offset-2 aria-pressed:outline-2 aria-pressed:outline-brand-600";
  return (
    <div role="group" aria-label={label} className="flex shrink-0 items-center gap-2 px-1.5">
      <span className="text-xs text-muted">{label}</span>
      {none && <button type="button" aria-label="None" title="None" aria-pressed={!value} onClick={() => onChange(undefined)} className={`${ring} bg-[linear-gradient(to_top_right,transparent_46%,var(--color-danger-700)_46%,var(--color-danger-700)_54%,transparent_54%)]`} />}
      {colors.map(([name, color]) => (
        <button key={color} type="button" aria-label={name} title={name} aria-pressed={value === color} onClick={() => onChange(color)} className={ring} style={{ background: color }} />
      ))}
      <label title="Any color" className={`${ring} relative overflow-hidden bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)]`}>
        <input type="color" aria-label={`${label}: any color`} value={value ?? "#ffffff"} onChange={(event) => onChange(event.target.value)} className="absolute inset-0 size-full cursor-pointer opacity-0" />
      </label>
    </div>
  );
}

export const select = "h-10 shrink-0 rounded-control border border-line-strong bg-surface px-2 text-base text-ink sm:h-9 sm:text-sm";
export const Divider = () => <span aria-hidden className="mx-1 h-6 w-px shrink-0 bg-line" />;

function Numbers({ label, value, min, max, step, onChange }: { label: string; value: number; min: number; max: number; step?: number; onChange: (value: number) => void }) {
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (field.current!.valueAsNumber !== value) field.current!.value = String(value); // it changed elsewhere, such as by pulling a corner
  }, [value]);
  return (
    <input
      ref={field}
      type="number"
      inputMode="decimal"
      aria-label={label}
      title={label}
      defaultValue={value}
      min={min}
      max={max}
      step={step}
      onChange={(event) => {
        const next = event.target.valueAsNumber;
        if (next >= min && next <= max) onChange(next);
      }}
      onBlur={(event) => (event.target.value = String(value))}
      onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
      className={`${select} w-18`}
    />
  );
}

const MARKS: [Mark, string, LucideIcon][] = [["highlight", "Highlight", Highlighter], ["underline", "Underline", Underline], ["strikeout", "Strike out", Strikethrough]];
const SIDES: [Side, string, LucideIcon][] = [["left", "Line up left", AlignStartVertical], ["center", "Line up centers", AlignCenterVertical], ["right", "Line up right", AlignEndVertical], ["top", "Line up top", AlignStartHorizontal], ["middle", "Line up middles", AlignCenterHorizontal], ["bottom", "Line up bottom", AlignEndHorizontal]];
const SHAPES: [Shape, string, LucideIcon][] = [["rectangle", "Rectangle", Square], ["ellipse", "Ellipse", Circle], ["line", "Line", Minus], ["arrow", "Arrow", ArrowUpRight]];
const ALIGN = [["left", "Align left", AlignLeft], ["center", "Center", AlignCenter], ["right", "Align right", AlignRight], ["justify", "Justify", AlignJustify]] as const;

type Props = {
  tool: Tool;
  looks: Looks;
  onLooks: (looks: Looks) => void;
  item?: Item;
  /** Two or more selected things. */
  group?: Item[];
  /** Every tap adds to what's selected. */
  several: boolean;
  onSeveral?: () => void;
  onAlign: (side: Side) => void;
  annotating: boolean;
  /** `key` joins quick changes of one thing into a single step to undo. */
  onItem: (item: Item, key?: string) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onOrder: (front: boolean) => void;
  onComment: () => void;
  /** Puts a copy of it on every other page. */
  onEveryPage?: () => void;
  /** Lets another picture take the place of this one. */
  onReplace?: () => void;
  /** Said instead of the tool's own hint. */
  hint?: string;
};

/** What can be changed right now: the selected thing, or how the next one will look. */
export function LookBar({ tool, looks, onLooks, item, group, several, onSeveral, onAlign, annotating, onItem, onDuplicate, onDelete, onOrder, onComment, onEveryPage, onReplace, hint }: Props) {
  /** Changes the selected item, or the look of the next one. */
  function controls() {
    const kind = item?.kind ?? { select: undefined, edit: undefined, text: "text", shape: "shape", draw: "ink", mark: "mark", note: "note", field: undefined, link: undefined }[tool];
    const set = (group: keyof Looks) => (change: object) => {
      if (item) onItem({ ...item, ...change } as Item, `${Object.keys(change)[0]} ${item.id}`);
      onLooks({ ...looks, [group]: { ...looks[group], ...("family" in change && change.family === "own" ? {} : change) } } as Looks);
    };
    if (kind === "text") {
      const now = item?.kind === "text" ? item : looks.text;
      const line = item?.kind === "text" ? item.line : undefined;
      const { leading = ROW } = item?.kind === "text" ? item : {};
      const change = set("text");
      const plain = now.family === "own" && line ? { family: line.look.family } : {}; // the PDF's own font has no bold or italic of its own
      return (
        <>
          <select aria-label="Font" title="Font" value={now.family} onChange={(event) => change({ family: event.target.value })} className={select}>
            {line && <option value="own">Same as the PDF</option>}
            {(Object.keys(FAMILIES) as Family[]).map((family) => (
              <option key={family} value={family}>
                {FAMILIES[family].label}
              </option>
            ))}
          </select>
          <Numbers label="Text size" value={Math.round(now.size * 10) / 10} min={4} max={400} onChange={(size) => change({ size })} />
          <IconButton name="Bold" icon={Bold} aria-pressed={now.bold} onClick={() => change({ bold: !now.bold, ...plain })} />
          <IconButton name="Italic" icon={Italic} aria-pressed={now.italic} onClick={() => change({ italic: !now.italic, ...plain })} />
          <Divider />
          {ALIGN.map(([align, name, icon]) => (
            <IconButton key={align} name={name} icon={icon} aria-pressed={now.align === align} onClick={() => change({ align })} />
          ))}
          {item && <span className="shrink-0 pl-1 text-xs text-muted">Line spacing</span>}
          {item && <Numbers label="Line spacing" value={Math.round(leading * 100) / 100} min={0.7} max={5} step={0.05} onChange={(leading) => onItem({ ...item, leading } as Item, `leading ${item.id}`)} />}
          <Divider />
          <Colors label="Color" value={now.color} onChange={(color) => change({ color })} />
        </>
      );
    }
    if (kind === "shape") {
      const now = item?.kind === "shape" ? item : looks.shape;
      const change = set("shape");
      const straight = now.shape === "line" || now.shape === "arrow";
      return (
        <>
          {!item && SHAPES.map(([shape, name, icon]) => <IconButton key={shape} name={name} icon={icon} aria-pressed={now.shape === shape} onClick={() => change({ shape })} />)}
          {!item && <Divider />}
          <Colors label="Line" value={now.color} onChange={(color) => change({ color })} />
          <Numbers label="Line thickness" value={now.thick} min={now.fill && !straight ? 0 : 0.5} max={50} onChange={(thick) => change({ thick })} />
          {!straight && <Colors label="Fill" value={now.fill} none onChange={(fill) => change({ fill, ...(!fill && !now.thick && { thick: 1 }) })} />}
        </>
      );
    }
    if (kind === "ink") {
      const now = item?.kind === "ink" ? item : looks.draw;
      return (
        <>
          <Colors label="Color" value={now.color} onChange={(color) => set("draw")({ color })} />
          <Numbers label="Line thickness" value={now.thick} min={0.5} max={50} onChange={(thick) => set("draw")({ thick })} />
        </>
      );
    }
    if (kind === "mark") {
      const now = item?.kind === "mark" ? item : looks.mark;
      return (
        <>
          {!(item?.kind === "mark" && !item.text) && MARKS.map(([mark, name, icon]) => <IconButton key={mark} name={name} icon={icon} aria-pressed={now.mark === mark} onClick={() => set("mark")({ mark, ...(mark !== "highlight" && now.mark === "highlight" && { color: "#d92d20" }), ...(mark === "highlight" && now.mark !== "highlight" && { color: "#ffe14d" }) })} />)}
          <Divider />
          <Colors label="Color" value={now.color} colors={now.mark === "highlight" ? MARKER_COLORS : COLORS.slice(0, 5)} onChange={(color) => set("mark")({ color })} />
        </>
      );
    }
    if (kind === "note") return <Colors label="Color" value={(item?.kind === "note" ? item : looks.note).color} colors={MARKER_COLORS} onChange={(color) => set("note")({ color })} />;
    return null;
  }

  const many = onSeveral && (
    <button type="button" aria-pressed={several} onClick={onSeveral} className={`${toggle} w-auto gap-1.5 px-2.5 text-sm font-medium`}>
      <SquareDashedMousePointer className="size-4.5" aria-hidden />
      Select several
    </button>
  );
  const comment = item && isComment(item, annotating);
  const fixed = isOwn(item); // it keeps its place between the other things of the page
  return (
    // Buttons here leave the cursor in the text that's being typed.
    <div data-looks onMouseDown={(event) => !(event.target as Element).closest("input, select") && event.preventDefault()} className="flex min-h-12 min-w-0 flex-1 items-center gap-0.5 overflow-x-auto px-2 [scrollbar-width:none]">
      {!item && many}
      {group && (
        <>
          <Divider />
          <p role="status" className="shrink-0 px-2 text-sm text-muted">{group.length} selected</p>
          {SIDES.map(([side, name, icon]) => (
            <IconButton key={side} name={name} icon={icon} onClick={() => onAlign(side)} />
          ))}
          <Divider />
          <IconButton name="Duplicate" icon={Copy} onClick={onDuplicate} />
          <IconButton name="Delete" icon={Trash2} onClick={onDelete} />
        </>
      )}
      {!group && controls()}
      {item && (
        <>
          <Divider />
          {comment && (
            <button type="button" onClick={onComment} className={`${toggle} w-auto gap-1.5 px-2.5 text-sm font-medium`}>
              <MessageSquare className="size-4.5" aria-hidden />
              {item.note ? "Edit comment" : "Add comment"}
            </button>
          )}
          {onEveryPage && (
            <button type="button" onClick={onEveryPage} className={`${toggle} w-auto gap-1.5 px-2.5 text-sm font-medium`}>
              <CopyPlus className="size-4.5" aria-hidden />
              On every page
            </button>
          )}
          {item.kind === "image" && onReplace && (
            <button type="button" onClick={onReplace} className={`${toggle} w-auto gap-1.5 px-2.5 text-sm font-medium`}>
              <ImageUp className="size-4.5" aria-hidden />
              Replace
            </button>
          )}
          {item.kind !== "mark" && <IconButton name="Duplicate" icon={Copy} onClick={onDuplicate} />}
          {!comment && !fixed && <IconButton name="Bring to front" icon={BringToFront} onClick={() => onOrder(true)} />}
          {!comment && !fixed && <IconButton name="Send to back" icon={SendToBack} onClick={() => onOrder(false)} />}
          <IconButton name="Delete" icon={Trash2} onClick={onDelete} />
          {many && <Divider />}
          {many}
        </>
      )}
      {!item && !group && <p className="shrink-0 px-2 text-sm text-muted">{several ? "Choose things one by one, or drag a box around them." : hint ?? TOOLS.find((one) => one.tool === tool)!.hint}</p>}
    </div>
  );
}
