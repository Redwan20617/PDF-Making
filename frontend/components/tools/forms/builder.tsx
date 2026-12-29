"use client";
import { CalendarDays, ChevronDownSquare, CircleDot, LayoutTemplate, List, MousePointer2, Redo2, ScanSearch, Signature, SquareCheck, TextCursorInput, Undo2, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Notice } from "@/components/ui/notice";
import { Progress } from "@/components/ui/progress";
import { toast } from "@/components/ui/toast";
import { findBlanks } from "@/lib/blanks";
import { moved, type Item, type Sheet } from "@/lib/editor";
import { commit, redo, settle, undo } from "@/lib/editing-state";
import { FIELDS, freeName, itemsOf, newField, shortName, ticks, type FieldItem, type FieldType, type NewField } from "@/lib/form";
import { baseName, plural } from "@/lib/format";
import { labelFor, wordsIn, type Words } from "@/lib/labels";
import { buildForm } from "@/lib/pdf/build-form";
import type { Editing } from "@/lib/pdf/editing";
import { fitIn, overlaps, placeTemplate, type Template } from "@/lib/templates";
import { Opening } from "../editor/opening";
import { describe, SheetView, type Looks } from "../editor/sheet-view";
import { Stage, useStage } from "../editor/stage";
import { IconButton, ToolButtons, type ToolButton } from "../editor/tool-bar";
import { useDraft } from "../editor/use-draft";
import { isBusyOrDone, JobView, Panel, useJob } from "../job";
import type { OnePdf } from "../single-pdf";
import { FieldBar, FieldSettings } from "./field-bar";
import { AdobeOnly } from "./no-fields";
import { Templates } from "./templates";

type Props = { pdf: OnePdf; /** Looks for blanks right away. */ finding: boolean; onStartOver: () => void };

/** Puts fields on the pages of a PDF, over the whole window. */
export const Builder = (props: Props) => (
  <Opening pdf={props.pdf} forms>
    {(reader) => (reader.form!.adobeOnly ? <AdobeOnly pdf={props.pdf} /> : <Build {...props} reader={reader} />)}
  </Opening>
);

const FIRST = "Option 1"; // of circles that belong together
type Tool = "select" | FieldType | "find" | "templates";
const ICONS: Record<FieldType, LucideIcon> = { text: TextCursorInput, check: SquareCheck, radio: CircleDot, dropdown: ChevronDownSquare, list: List, date: CalendarDays, signature: Signature };
const TOOLS: ToolButton<Tool>[] = [
  { tool: "select", name: "Select", icon: MousePointer2, hint: "Select a field to move, change or delete it." },
  ...(["text", "check", "radio", "dropdown", "date", "signature"] as const).map((tool) => ({ tool, name: FIELDS[tool].name, icon: ICONS[tool], hint: `Choose a place on the page, or drag ${ticks(tool) ? "a box" : "to set the size"}.` })),
  { tool: "find", name: "Find blanks", icon: ScanSearch },
  { tool: "templates", name: "Templates", icon: LayoutTemplate },
];
const LOOKS = {} as Looks; // only new fields have one here
/** What all places of a field have in common. */
const SHARED = ["name", "hint", "required", "options", "open", "most", "format", "look"] as const;

/** Letters of the usual size if there's room for them. Lower boxes get letters that fit. */
const sized = <T extends NewField & { h: number }>(item: T): T => (item.h < 16 || item.look.cells ? item : { ...item, look: { ...item.look, size: 11 } });

function Build({ pdf, finding, onStartOver, reader }: Props & { reader: Editing }) {
  const { file, close } = pdf;
  const runner = useJob();
  const [tool, setTool] = useState<Tool>("select");
  const [open, setOpen] = useState<"settings" | "templates">();
  const [listed, setListed] = useState(() => matchMedia("(min-width: 1024px)").matches);
  const [looking, setLooking] = useState<number>();
  const [notice, setNotice] = useState(() => (reader.form!.fields.some(({ signed }) => signed) ? "This form has a digital signature. It won't be valid in the new file." : undefined));
  const words = useRef(new Map<number, Words[]>());

  /** Names a field after the words beside it. */
  function named(item: FieldItem, others: FieldItem[], fallback = FIELDS[item.type].name): FieldItem {
    const here = others.filter(({ sheet }) => sheet === item.sheet).map((one) => ({ ...one, ticks: ticks(one.type) }));
    const said = (asTick: boolean) => shortName(labelFor(item, words.current.get(item.sheet - 1) ?? [], asTick, here) ?? "");
    const taken = new Set(others.map(({ name }) => name));
    const label = said(false);
    if (item.type !== "radio") {
      const own = ticks(item.type) ? said(true) : label;
      return { ...item, name: freeName(own || fallback, taken, !own && fallback === FIELDS[item.type].name) };
    }
    const choice = said(true);
    return { ...item, name: freeName(label || "Question", taken, !label), choice: choice && choice !== label ? choice : FIRST };
  }
  const { state, setState, selected, on, nextId, duplicate, remove } = useDraft({
    first: () => ({ sheets: reader.sizes.map((size, page): Sheet => ({ id: page + 1, page, turn: 0, size })), items: itemsOf(reader.form!.fields, reader.sizes.length + 1), removed: {} }),
    busy: isBusyOrDone(runner),
    onPlaced: () => setTool("select"),
    onOpen: () => setOpen("settings"),
    onEscape: () => setTool("select"),
    finish: (item, others) => sized(named(item as FieldItem, others as FieldItem[])),
    copy(one, others) {
      const [item, all] = [one as FieldItem, others as FieldItem[]];
      const { size } = state.present.sheets.find(({ id }) => id === item.sheet)!;
      // As far from this one as the next choice is, and in the same direction, but not on top of another field.
      const mates = item.type === "radio" ? all.filter((one) => one.type === "radio" && one.name === item.name && one.sheet === item.sheet && one.id !== item.id) : [];
      const [near] = mates.toSorted((a, b) => Math.hypot(a.x - item.x, a.y - item.y) - Math.hypot(b.x - item.x, b.y - item.y));
      const beside = near && Math.abs(near.y - item.y) < item.h / 2;
      const [across, down] = [beside ? Math.abs(near.x - item.x) : item.w + 12, near && !beside ? Math.abs(near.y - item.y) : item.h + (ticks(item.type) ? 6 : 8)];
      const row = [1, 2, 3, 4, 5, 6, 7, 8].map((times) => [across * times, 0]);
      const column = [1, 2, 3, 4, 5, 6, 7, 8].map((times) => [0, down * times]);
      const free = ([x, y]: number[]) => item.x + x + item.w <= size[0] && item.y + y + item.h <= size[1] && !all.some((one) => one.sheet === item.sheet && overlaps(one, moved(item, x, y) as FieldItem, 0));
      const [x, y] = (beside ? [...row, ...column] : [...column, ...row]).find(free) ?? [12, -12];
      // Where it goes, no circle or box is printed on the page, so it needs one of its own.
      const copy = { ...(moved(item, x, y) as FieldItem), own: undefined, ...(ticks(item.type) && !item.ink && { ink: newField(item.type).ink, edge: 1 }) };
      if (item.type !== "radio") return named(copy, all, item.name);
      const { choice } = named(copy, all);
      const taken = new Set(all.filter(({ type, name }) => type === "radio" && name === item.name).map((mate) => mate.choice));
      return { ...copy, choice: freeName(choice, taken, choice === FIRST) };
    },
  });
  const { sheets } = state.present;
  const items = state.present.items as FieldItem[];
  const field = selected as FieldItem | undefined;
  const changed = state.past.length > 0;
  const stage = useStage({ sheets, runner, changed, onClose: close });
  const { sheet, zoom, working, show } = stage;

  const wordsOf = useCallback(async (page: number) => {
    if (!words.current.has(page)) words.current.set(page, await reader.read(page).then(({ cells }) => wordsIn(cells), () => []));
    return words.current.get(page)!;
  }, [reader]);
  useEffect(() => void wordsOf(sheet.page!), [sheet, wordsOf]);

  const itemsOn = useMemo(() => {
    const lists = new Map<number, Item[]>();
    for (const item of items) lists.set(item.sheet, [...(lists.get(item.sheet) ?? []), item]);
    return ({ id }: Sheet) => lists.get(id) ?? [];
  }, [items]);
  const looks = useMemo((): Looks => (tool === "select" || tool === "find" || tool === "templates" ? LOOKS : { ...LOOKS, field: newField(tool) }), [tool]);

  // ---- The selected field ----

  /** Changes a field in all its places, or only the place itself. */
  const change = (item: FieldItem, change: Partial<FieldItem>) =>
    setState((now) => {
      const shared = Object.fromEntries(Object.entries(change).filter(([key]) => (SHARED as readonly string[]).includes(key)));
      return commit(now, { items: now.present.items.map((one) => (one.id === item.id ? { ...one, ...change } as Item : one.kind === "field" && one.name === item.name && one.type === item.type ? { ...one, ...shared } : one)) });
    });
  function rename(item: FieldItem, wanted: string) {
    const name = freeName(wanted, new Set(items.filter((one) => one.name !== item.name).map((one) => one.name)));
    if (name !== wanted) toast(`Another field is called “${wanted}”, so this one is now “${name}”.`);
    change(item, { name });
  }

  // ---- Finding blanks ----

  const stopped = useRef(false);
  const latest = useRef(items);
  useEffect(() => void (latest.current = items), [items]);
  /** Puts new fields on the pages in one step. */
  const addAll = useCallback((fields: Parameters<typeof fitIn>[0]) => {
    const added = fitIn(fields, latest.current, () => nextId.current++);
    if (added.length) setState((now) => commit(settle(now), { items: [...settle(now).present.items, ...added] }));
    return added;
  }, [nextId, setState]);
  const find = useCallback(async () => {
    stopped.current = false;
    setNotice(undefined);
    const found: Parameters<typeof fitIn>[0] = [];
    let unread = 0;
    for (let page = 0; page < reader.sizes.length && !stopped.current; page++) {
      setLooking(page);
      const [w, h] = reader.sizes[page];
      const scale = Math.min(2, Math.sqrt(6_000_000 / (w * h)));
      try {
        const canvas = await reader.draw({ id: page, page, turn: 0 }, w * scale);
        const picture = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
        for (const { type, cells, multiline, name, choice, ...box } of findBlanks(picture, canvas.width / w, await wordsOf(page))) {
          const plain = newField(type);
          found.push(sized({ ...plain, ...box, page, name, choice: choice || `Option ${found.filter((one) => one.type === "radio" && one.name === name && one.page === page).length + 1}`, most: cells, look: { ...plain.look, multiline: !!multiline, cells }, ink: undefined }));
        }
      } catch {
        unread++;
      }
      await new Promise((resolve) => setTimeout(resolve)); // lets the page keep up
    }
    setLooking(undefined);
    if (stopped.current && !found.length) return;
    const added = addAll(found);
    const failed = unread ? ` ${plural(unread, "page")} couldn't be read.` : "";
    if (added.length) {
      toast(`Found ${plural(added.length, "blank")}. Check them before you save.${failed}`, "success");
      show({ sheet: added[0].sheet, turn: 0 }, [added[0].x, added[0].y]);
    } else setNotice(`${found.length ? "Every blank we found already has a field." : "No blanks were found. Choose a kind of field, then a place on the page."}${failed}`);
  }, [reader, wordsOf, addAll, show]);
  const started = useRef(!finding);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void find();
  }, [find]);
  useEffect(() => () => void (stopped.current = true), []);

  function useTemplate(template: Template) {
    const { fields, missing } = placeTemplate(template, sheets);
    const added = addAll(fields);
    const rest = [missing && `${plural(missing, "field")} for pages this PDF doesn't have`, fields.length - added.length && `${plural(fields.length - added.length, "field")} where there already is one`].filter(Boolean);
    toast(`Added ${plural(added.length, "field")}.${rest.length ? ` Left out ${rest.join(", and ")}.` : ""}`, added.length ? "success" : "info");
    setOpen(undefined);
  }

  function choose(next: Tool) {
    setState(settle);
    setNotice(undefined);
    if (next === "find") return void (looking === undefined && find());
    if (next === "templates") return setOpen("templates");
    setTool(next);
  }
  const save = () => {
    setState(settle);
    void runner.run(async (options) => {
      const { blob, pages } = await buildForm(file, items, options);
      return { outputs: [{ name: `${baseName(file.name)}-form.pdf`, blob, detail: `${plural(items.length, "field")}, ${plural(pages, "page")}` }] };
    });
  };

  if (working) {
    return (
      <Panel>
        <JobView runner={runner} title="Your form is ready" backLabel="Keep editing" onStartOver={onStartOver} />
      </Panel>
    );
  }
  const hint = tool === "select" && !items.length ? "Choose a kind of field, or let us find the blanks." : TOOLS.find((one) => one.tool === tool)!.hint;
  return (
    <Stage
      stage={stage}
      label={`Making a form of ${file.name}`}
      title={file.name}
      lost="Your changes will be lost."
      onBackground={() => on.select()}
      actions={
        <>
          <IconButton name="Undo" icon={Undo2} disabled={!state.past.length} onClick={() => setState(undo)} />
          <IconButton name="Redo" icon={Redo2} disabled={!state.future.length} onClick={() => setState(redo)} />
          <IconButton name="List of fields" icon={List} aria-pressed={listed} onClick={() => setListed(!listed)} />
          <Button onClick={save} disabled={!changed || looking !== undefined}>
            Save PDF
          </Button>
        </>
      }
      bar={
        <div className="flex flex-col-reverse sm:flex-col">
          <ToolButtons tools={TOOLS} tool={tool} onTool={choose} />
          <div className="flex min-h-12 min-w-0 items-center gap-0.5 overflow-x-auto border-line px-2 [scrollbar-width:none] max-sm:border-b sm:border-t">
            {field ? (
              <FieldBar item={field} onChange={(next) => change(field, next)} onRename={(name) => rename(field, name)} onSettings={() => setOpen("settings")} onDuplicate={duplicate} onDelete={remove} />
            ) : (
              <p className="shrink-0 px-2 text-sm text-muted">{hint}</p>
            )}
          </div>
        </div>
      }
      side={
        listed && (
          <nav aria-label="List of fields" className="flex w-64 flex-col border-line bg-surface max-lg:absolute max-lg:inset-0 max-lg:z-10 max-lg:w-auto lg:border-r">
            <FieldList
              items={items}
              pages={sheets.length}
              selected={field?.id}
              onSelect={(item) => {
                on.select(item);
                show(item, [item.x, item.y]);
                if (!matchMedia("(min-width: 1024px)").matches) setListed(false);
              }}
            />
            <Button className="m-3 lg:hidden" onClick={() => setListed(false)}>
              Show the pages
            </Button>
          </nav>
        )
      }
      over={
        <div className="absolute inset-x-3 top-3 z-10 mx-auto w-fit max-w-lg">
          {looking !== undefined && (
            <div className="grid w-80 max-w-full gap-3 rounded-card bg-surface p-4 shadow-raised">
              <Progress label={`Looking for blanks on page ${looking + 1} of ${sheets.length}`} value={looking} max={sheets.length} />
              <Button variant="secondary" onClick={() => (stopped.current = true)}>
                Stop
              </Button>
            </div>
          )}
          <div role="status">
            {notice && (
              <div className="rounded-control shadow-raised">
                <Notice tone="warning">{notice}</Notice>
              </div>
            )}
          </div>
        </div>
      }
    >
      <JobView runner={runner} title="" backLabel="" />
      {sheets.map((one, index) => (
        <SheetView
          key={one.id}
          sheet={one}
          place={index + 1}
          items={itemsOn(one)}
          reader={reader}
          zoom={zoom}
          tool={looks.field ? "field" : "select"}
          looks={looks}
          selected={field?.sheet === one.id ? field : undefined}
          typing={false}
          hits={NONE}
          fonts={0}
          on={on}
        />
      ))}
      <Modal open={open === "settings" && !!field} onClose={() => setOpen(undefined)} title={field ? `${FIELDS[field.type].name} settings` : ""}>
        {open === "settings" && field && (
          <FieldSettings
            item={field}
            onSave={(next) => {
              change(field, next);
              setOpen(undefined);
            }}
          />
        )}
      </Modal>
      <Modal open={open === "templates"} onClose={() => setOpen(undefined)} title="Templates">
        {open === "templates" && <Templates sheets={sheets} items={items} name={baseName(file.name)} onUse={useTemplate} />}
      </Modal>
    </Stage>
  );
}
const NONE: [] = [];

/** All fields by name, for finding one, and for using this page without seeing the picture. */
function FieldList({ items, pages, selected, onSelect }: { items: FieldItem[]; pages: number; selected?: number; onSelect: (item: FieldItem) => void }) {
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => void list.current?.querySelector("[aria-pressed=true]")?.scrollIntoView({ block: "nearest" }), [selected]);
  if (!items.length) return <p className="flex-1 p-4 text-sm text-muted">No fields yet.</p>;
  const sorted = items.toSorted((a, b) => a.sheet - b.sheet || (Math.abs(a.y + a.h - b.y - b.h) > 6 ? a.y + a.h - b.y - b.h : a.x - b.x));
  return (
    <ul ref={list} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2">
      {sorted.map((item) => {
        const Icon = ICONS[item.type];
        return (
          <li key={item.id}>
            <button type="button" aria-pressed={item.id === selected} aria-label={describe(item)} onClick={() => onSelect(item)} className="flex min-h-10 w-full items-center gap-2.5 rounded-control px-2 py-1.5 text-left text-sm hover:bg-brand-50 aria-pressed:bg-brand-100 aria-pressed:text-brand-700">
              <Icon className="size-4 shrink-0 text-muted" aria-hidden />
              <span className="min-w-0 flex-1 truncate">
                {item.name}
                {item.type === "radio" && item.choice && <span className="text-muted">: {item.choice}</span>}
              </span>
              {item.required && <span className="text-xs text-muted">Required</span>}
              {pages > 1 && <span className="text-xs text-muted tabular-nums">p. {item.sheet}</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
