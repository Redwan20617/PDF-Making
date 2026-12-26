"use client";
import { PanelLeft, Redo2, Search, Undo2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Notice } from "@/components/ui/notice";
import { moveItem } from "@/components/ui/sortable";
import { toast } from "@/components/ui/toast";
import { isComment, turned, type Item, type Sheet } from "@/lib/editor";
import { changeItem, commit, redo, removedIn, selectedIn, settle, undo, type State } from "@/lib/editing-state";
import { baseName, plural } from "@/lib/format";
import { keepsEveryPage } from "@/lib/pages";
import { editPdf } from "@/lib/pdf/edit";
import type { Editing } from "@/lib/pdf/editing";
import { layOut, registerFonts } from "@/lib/type";
import { isBusyOrDone, JobView, Panel, useJob } from "../job";
import { LEFTOVERS, LossNotice } from "../loss-notice";
import type { OnePdf } from "../single-pdf";
import { FindBar, type Found } from "./find-bar";
import { Opening } from "./opening";
import { PagesPanel } from "./pages-panel";
import { SheetView, type Looks, type Tool } from "./sheet-view";
import { Stage, useStage } from "./stage";
import { IconButton, LookBar, ToolButtons, toolsFor } from "./tool-bar";
import { useDraft } from "./use-draft";

type Props = { pdf: OnePdf; annotating: boolean; onStartOver: () => void };

/** The editor, over the whole window. */
export const Workspace = (props: Props) => <Opening pdf={props.pdf}>{(reader) => <Editor {...props} reader={reader} />}</Opening>;

const LOOKS: Looks = {
  text: { size: 14, color: "#000000", family: "sans", bold: false, italic: false, align: "left" },
  shape: { shape: "rectangle", color: "#d92d20", thick: 2 },
  draw: { color: "#2447d8", thick: 2 },
  mark: { mark: "highlight", color: "#ffe14d" },
  note: { color: "#ffe14d" },
};

function Editor({ pdf, annotating, onStartOver, reader }: Props & { reader: Editing }) {
  const { file, info, close } = pdf;
  const runner = useJob();
  const picker = useRef<HTMLInputElement>(null);
  const [tool, setTool] = useState<Tool>("select");
  const [looks, setLooks] = useState(LOOKS);
  const [pagesOpen, setPagesOpen] = useState(false);
  const [commenting, setCommenting] = useState(false);
  const [finding, setFinding] = useState(false);
  const [found, setFound] = useState<Found[]>([]);
  const [hit, setHit] = useState(0);
  const [unchangeable, setUnchangeable] = useState<string>();
  const { state, setState, selected, on, nextId, duplicate, remove } = useDraft({
    first: () => ({ sheets: reader.sizes.map((size, page): Sheet => ({ id: page + 1, page, turn: 0, size })), items: [], removed: {} }),
    busy: isBusyOrDone(runner),
    onPlaced(then) {
      setTool("select");
      if (then === "comment") setCommenting(true);
    },
    onOpen: (item) => isComment(item, annotating) && setCommenting(true),
    onEscape: () => setTool("select"),
    onFind: () => setFinding(true),
  });

  const { present, past, future, pending, typing } = state;
  const { sheets } = present;
  const removed = useMemo(() => removedIn({ present, pending } as State), [present, pending]);
  const changed = past.length > 0;
  const stage = useStage({ sheets, runner, changed, onClose: close });
  const { at, sheet, scroller, zoom, working, goTo, setCurrent, show, comeCloser } = stage;

  // Comments come last, because that's where other readers draw them: over the page.
  const itemsOn = useMemo(() => {
    const all = pending ? [...present.items, pending.item] : present.items;
    const lists = new Map<number, Item[]>();
    for (const item of [...all.filter((one) => !isComment(one, annotating)), ...all.filter((one) => isComment(one, annotating))]) lists.set(item.sheet, [...(lists.get(item.sheet) ?? []), item]);
    return ({ id }: Sheet) => lists.get(id) ?? [];
  }, [present.items, pending, annotating]);
  const removedOn = ({ page }: Sheet) => (page === null ? undefined : removed[page]);

  const choose = (next: Tool) => {
    setState(settle);
    setTool(next);
  };

  // ---- Pages ----

  const changeSheets = (next: Sheet[], open = sheet.id) => {
    setState((now) => {
      const settled = settle(now);
      const there = new Set(next.map(({ id }) => id));
      return commit(settled, { sheets: next, items: settled.present.items.filter((item) => there.has(item.sheet)) });
    });
    setCurrent(open);
    requestAnimationFrame(() => requestAnimationFrame(() => goTo(open))); // once it's there
  };
  const complete = keepsEveryPage(sheets, info.pages);

  // ---- Search ----

  const showHit = useCallback((all: Found[], index: number) => {
    const one = all[index];
    if (!one) return;
    show(one, [one.boxes[0].x, one.boxes[0].y]);
    setHit(index);
  }, [show]);
  const lastFound = useRef(0);
  const onFound = useCallback((all: Found[]) => {
    setFound(all);
    // Starts at the page that's open, but stays put when only the page changed.
    if (all.length && !lastFound.current) showHit(all, 0);
    else setHit((now) => Math.min(now, Math.max(0, all.length - 1)));
    lastFound.current = all.length;
  }, [showHit]);
  const closeFind = () => {
    setFinding(false);
    setFound([]);
    lastFound.current = 0;
  };
  const hitsOn = useMemo(() => {
    const lists = new Map<number, (Found & { current: boolean })[]>();
    found.forEach((one, i) => lists.set(one.sheet, [...(lists.get(one.sheet) ?? []), { ...one, current: i === hit }]));
    const none: (Found & { current: boolean })[] = [];
    return ({ id }: Sheet) => lists.get(id) ?? none;
  }, [found, hit]);

  // ---- Changing words of the PDF ----

  useEffect(() => {
    if (tool !== "edit" || !sheet || sheet.page === null) return setUnchangeable(undefined);
    let active = true;
    void reader.read(sheet.page).catch(() => undefined).then((text) => {
      if (!active) return;
      setUnchangeable(text?.lines.length ? undefined : text?.cells.length ? "The words on this page are stored in a way that can't be changed here. You can add new text." : "This page has no words to change. It may be a scan or a picture. You can add new text.");
    });
    return () => void (active = false);
  }, [tool, sheet, reader]);
  useEffect(() => {
    if (tool !== "edit") return;
    let active = true;
    // More pages show more letters of each font. shortcut: the first 100 pages, read more if people miss letters in long files.
    void (async () => {
      for (let page = 0; active && page < Math.min(100, info.pages); page++) await reader.read(page).catch(() => undefined);
    })();
    return () => void (active = false);
  }, [tool, reader, info.pages]);

  const [fonts, setFonts] = useState(0);
  useEffect(() => registerFonts(() => setFonts((now) => now + 1)), []);

  const warning =
    selected?.kind === "text" && selected.line && selected.text && layOut(selected, Infinity).replaced ? "The PDF's own font doesn't have all these letters, so this line uses a similar one."
    : selected?.kind === "shape" && selected.fill && !annotating ? "A shape covers what's under it, but doesn't remove it from the file."
    : selected ? undefined : unchangeable;

  const typed = typing && selected?.kind === "text" ? selected : undefined;
  useEffect(() => {
    if (typed) comeCloser(typed);
  }, [typed?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Images ----

  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((url) => URL.revokeObjectURL(url)), []);
  async function addImage(image?: File) {
    if (!image) return;
    const url = URL.createObjectURL(image);
    urls.current.push(url);
    const picture = new Image();
    picture.src = url;
    const fits = ["image/jpeg", "image/png"].includes(image.type) && (await picture.decode().then(() => picture.naturalWidth > 0, () => false));
    if (!fits) return toast(`${image.name} isn't a JPG or PNG picture that can be opened.`, "error");
    const [width, height] = turned(sheet.size, sheet.turn);
    const scale = Math.min(0.75, (width * 0.6) / picture.naturalWidth, (height * 0.6) / picture.naturalHeight);
    const [w, h] = [picture.naturalWidth * scale, picture.naturalHeight * scale];
    // In the middle of what's on the screen.
    const view = scroller.current!.getBoundingClientRect();
    const page = scroller.current!.querySelector(`[data-sheet="${sheet.id}"]`)!.getBoundingClientRect();
    const middle = ([low, high]: number[], [from, to]: number[], size: number, whole: number) => Math.min(whole - size, Math.max(0, (Math.max(low, from) + Math.min(high, to)) / 2 / zoom - from / zoom - size / 2));
    on.add({ id: on.nextId(), sheet: sheet.id, turn: sheet.turn, kind: "image", file: image, url, w, h, x: middle([view.left, view.right], [page.left, page.right], w, width), y: middle([view.top, view.bottom], [page.top, page.bottom], h, height) }, "select");
  }

  // ---- The selected thing ----

  const order = (front: boolean) => setState((now) => {
    const item = selectedIn(now)!;
    const { present: draft } = now.pending ? changeItem(now, item) : now;
    const others = draft.items.filter(({ id }) => id !== item.id);
    return { ...commit(now, { ...draft, items: front ? [...others, item] : [item, ...others] }), pending: undefined };
  });

  const save = () => {
    const draft = settle(state).present;
    setState(settle);
    void runner.run(async (options) => {
      const { blob, pages, leftovers } = await editPdf(file, draft, annotating, options);
      return { outputs: [{ name: `${baseName(file.name)}-${annotating ? "annotated" : "edited"}.pdf`, blob, detail: plural(pages, "page") }], note: leftovers ? LEFTOVERS : undefined };
    });
  };

  if (working) {
    return (
      <Panel>
        <JobView runner={runner} title={annotating ? "Your annotated PDF is ready" : "Your edited PDF is ready"} backLabel="Keep editing" onStartOver={onStartOver} />
      </Panel>
    );
  }
  return (
    <Stage
      stage={stage}
      label={`Editing ${file.name}`}
      title={file.name}
      lost="Your changes will be lost."
      onBackground={() => on.select()}
      onPaste={(event) => {
        const image = !annotating && [...event.clipboardData.files].find(({ type }) => type.startsWith("image/"));
        if (!image) return;
        event.preventDefault();
        void addImage(image);
      }}
      onDragOver={(event) => event.dataTransfer.types.includes("Files") && event.preventDefault()}
      onDrop={(event) => {
        if (!event.dataTransfer.files.length) return;
        event.preventDefault(); // or the browser would open the file, and everything here would be lost
        if (!annotating) void addImage(event.dataTransfer.files[0]);
      }}
      actions={
        <>
          <IconButton name="Undo" icon={Undo2} disabled={!past.length} onClick={() => setState(undo)} />
          <IconButton name="Redo" icon={Redo2} disabled={!future.length} onClick={() => setState(redo)} />
          <IconButton name="Search" icon={Search} aria-pressed={finding} onClick={() => (finding ? closeFind() : setFinding(true))} />
          <IconButton name="Pages" icon={PanelLeft} aria-pressed={pagesOpen} className="lg:hidden" onClick={() => setPagesOpen(!pagesOpen)} />
          <Button onClick={save} disabled={!changed}>
            Save PDF
          </Button>
        </>
      }
      bar={
        <>
          <div className="flex flex-col-reverse sm:flex-col">
            <ToolButtons tools={toolsFor(annotating)} tool={tool} onTool={(one) => (one === "image" ? picker.current?.click() : choose(one))} />
            <div className="flex border-line max-sm:border-b sm:border-t">
              <LookBar
                tool={tool}
                looks={looks}
                onLooks={setLooks}
                item={selected}
                annotating={annotating}
                onItem={on.change}
                onDuplicate={duplicate}
                onDelete={remove}
                onOrder={order}
                onComment={() => setCommenting(true)}
                hint={tool === "select" && !present.items.length ? (annotating ? "Choose a tool to start." : "Choose a tool to add something, or Edit text to change words of the PDF.") : undefined}
              />
            </div>
          </div>
          <input
            ref={picker}
            type="file"
            hidden
            accept=".jpg,.jpeg,.png,image/jpeg,image/png"
            aria-label="Choose an image"
            onChange={(event) => {
              void addImage(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
        </>
      }
      side={
        <nav aria-label="Pages" className={`flex-col border-line bg-surface max-lg:absolute max-lg:inset-0 max-lg:z-10 lg:flex lg:w-44 lg:border-r ${pagesOpen ? "flex" : "hidden"}`}>
          <PagesPanel
            sheets={sheets}
            current={sheet.id}
            reader={reader}
            itemsOn={itemsOn}
            removedOn={removedOn}
            onGo={goTo}
            onMove={(from, to) => changeSheets(moveItem(sheets, from, to), sheets[from].id)}
            onTurn={() => changeSheets(sheets.map((one) => (one === sheet ? { ...one, turn: (one.turn + 90) % 360 } : one)))}
            onAdd={() => {
              const id = nextId.current++;
              changeSheets(sheets.toSpliced(at + 1, 0, { id, page: null, turn: 0, size: turned(sheet.size, sheet.turn) }), id);
            }}
            onDelete={() => changeSheets(sheets.filter((one) => one !== sheet), (sheets[at + 1] ?? sheets[at - 1]).id)}
          >
            {!complete && (info.hasBookmarks || info.hasForm || info.hasFiles) && (
              <div className="pb-3">
                <LossNotice infos={[info]} />
              </div>
            )}
          </PagesPanel>
          <Button className="m-3 lg:hidden" onClick={() => setPagesOpen(false)}>
            Done
          </Button>
        </nav>
      }
      over={
        <>
          <div role="status" className="pointer-events-none absolute inset-x-3 top-3 z-10 mx-auto w-fit max-w-lg">
            {warning && (
              <div className="rounded-control shadow-raised">
                <Notice tone="warning">{warning}</Notice>
              </div>
            )}
          </div>
          {finding && <FindBar reader={reader} sheets={sheets} items={present.items} removed={present.removed} found={found} at={hit} onFound={onFound} onMove={(to) => showHit(found, (to + found.length) % found.length)} onClose={closeFind} />}
        </>
      }
    >
      <JobView runner={runner} title="" backLabel="" />
      {sheets.map((one, index) => (
        <SheetView
          key={one.id}
          sheet={one}
          place={index + 1}
          items={itemsOn(one)}
          removed={removedOn(one)}
          reader={reader}
          zoom={zoom}
          tool={tool}
          looks={looks}
          selected={selected?.sheet === one.id ? selected : undefined}
          typing={typing && selected?.sheet === one.id}
          hits={hitsOn(one)}
          fonts={fonts}
          on={on}
        />
      ))}
      <Modal open={commenting && !!selected} onClose={() => setCommenting(false)} title="Comment">
        {selected && commenting && (
          <CommentForm
            note={selected.note}
            onSave={(note) => {
              if (note !== (selected.note ?? "")) on.change({ ...selected, note: note || undefined });
              setCommenting(false);
            }}
          />
        )}
      </Modal>
    </Stage>
  );
}

function CommentForm({ note, onSave }: { note?: string; onSave: (note: string) => void }) {
  const [text, setText] = useState(note ?? "");
  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(text.trim());
      }}
    >
      <textarea autoFocus aria-label="Comment" value={text} onChange={(event) => setText(event.target.value)} rows={5} className="w-full rounded-control border border-line-strong bg-surface p-3 text-base" />
      <Button type="submit" className="justify-self-end">
        Save comment
      </Button>
    </form>
  );
}
