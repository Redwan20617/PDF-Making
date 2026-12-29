"use client";
import { PanelLeft, Redo2, Search, Undo2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Notice } from "@/components/ui/notice";
import { moveItem } from "@/components/ui/sortable";
import { toast } from "@/components/ui/toast";
import { LOCALE } from "@/lib/bangla";
import { aligned, boundsOf, isComment, turned, type Item, type Point, type Sheet } from "@/lib/editor";
import { changeItem, commit, learn, readOn, redo, removedIn, selectedIn, settle, undo } from "@/lib/editing-state";
import { baseName, plural } from "@/lib/format";
import { keepsEveryPage } from "@/lib/pages";
import { editPdf } from "@/lib/pdf/edit";
import type { Editing } from "@/lib/pdf/editing";
import { itemsOf, layersOf, spread } from "@/lib/spread";
import { layOut, loadFonts, registerFonts } from "@/lib/type";
import { isBusyOrDone, JobView, Panel, useJob } from "../job";
import { LEFTOVERS, LossNotice } from "../loss-notice";
import type { OnePdf } from "../single-pdf";
import { FindBar, useFind } from "./find-bar";
import { Opening } from "./opening";
import { PagesPanel } from "./pages-panel";
import { SheetView, type Looks, type Tool } from "./sheet-view";
import { SignatureForm } from "./signature-form";
import { Stage, useStage } from "./stage";
import { IconButton, LookBar, ToolButtons, toolsFor } from "./tool-bar";
import { useDraft } from "./use-draft";

/** `signing` offers only what's needed to sign, and leaves the pages alone. */
type Props = { pdf: OnePdf; annotating: boolean; signing?: boolean; onStartOver: () => void };

/** The editor, over the whole window. */
export const Workspace = (props: Props) => <Opening pdf={props.pdf}>{(reader) => <Editor {...props} reader={reader} />}</Opening>;

type Hand = "signature" | "initials";
const SIGNED = "Your signature is now part of the page, like ink on paper. It doesn't come with a certificate that proves who signed, or that the file wasn't changed later.";

const LOOKS: Looks = {
  text: { size: 14, color: "#000000", family: "sans", bold: false, italic: false, align: "left" },
  shape: { shape: "rectangle", color: "#d92d20", thick: 2 },
  draw: { color: "#2447d8", thick: 2 },
  mark: { mark: "highlight", color: "#ffe14d" },
  note: { color: "#ffe14d" },
};

function Editor({ pdf, annotating, signing = false, onStartOver, reader }: Props & { reader: Editing }) {
  const { file, info, close } = pdf;
  const runner = useJob();
  const picker = useRef<HTMLInputElement>(null);
  const clicked = useRef<Point>(undefined);
  const [tool, setTool] = useState<Tool>("select");
  const [looks, setLooks] = useState(LOOKS);
  const [pagesOpen, setPagesOpen] = useState(false);
  const [commenting, setCommenting] = useState(false);
  const [several, setSeveral] = useState(false);
  const [unchangeable, setUnchangeable] = useState<string>();
  const { state, setState, selected: opened, chosen: picked, on, nextId, duplicate, remove } = useDraft({
    first: () => ({ sheets: reader.sizes.map((size, page): Sheet => ({ id: page + 1, page, turn: 0, size })), items: [], removed: {} }),
    busy: isBusyOrDone(runner),
    onPlaced(then) {
      setTool("select");
      if (then === "comment") setCommenting(true);
    },
    onOpen: (item) => isComment(item, annotating) && setCommenting(true),
    onEscape() {
      setTool("select");
      setSeveral(false);
    },
    onFind: () => setFinding(true),
  });

  const { present, past, future, pending, typing, bodies } = state;
  /** Everything as it's shown: also what's only opened, and text that goes on over several pages. */
  const shown = useMemo(() => {
    // Comments come last, because that's where other readers draw them: over the page.
    const all = [...present.items, ...(pending ?? []).map(({ item }) => item)];
    const draft = { ...present, items: [...all.filter((one) => !isComment(one, annotating)), ...all.filter((one) => isComment(one, annotating))], removed: removedIn({ present, pending }) };
    const spreads = spread(draft, bodies);
    return { draft, spreads, lists: itemsOf(spreads, draft.items) };
  }, [present, pending, bodies, annotating]);
  const { sheets, waits } = shown.spreads;
  const chosen = picked.map((item) => shown.spreads.placed.get(item.id) ?? item);
  const selected = opened && chosen[0];
  const itemsOn = ({ id }: Sheet) => shown.lists.get(id) ?? [];
  const layersOn = (sheet: Sheet) => layersOf(sheet, shown.spreads, shown.draft);
  const changed = past.length > 0;

  useEffect(() => {
    if (waits === undefined) return;
    let active = true;
    void readOn(reader, bodies, waits).then((read) => active && setState((now) => learn(now, read)));
    return () => void (active = false);
  }, [waits, bodies, reader, setState]);
  const stage = useStage({ sheets, runner, changed, onClose: close });
  const { at, sheet, scroller, zoom, working, goTo, setCurrent, show, comeCloser } = stage;
  const { finding, setFinding, hitsOn, bar: search } = useFind(show);

  const choose = (next: Tool) => {
    setState(settle);
    setSeveral(false);
    setTool(next);
  };

  // ---- Pages ----

  /** Pages that were added for text that didn't fit aren't part of the document. They follow from it. */
  const lasting = (all: Sheet[]) => all.flatMap(({ id }) => present.sheets.find((one) => one.id === id) ?? []);
  const changeSheets = (next: Sheet[], open = sheet.id) => {
    setState((now) => {
      const settled = settle(now);
      const there = new Set(next.map(({ id }) => id));
      return commit(settled, { sheets: next, items: settled.present.items.filter((item) => there.has(Math.floor(item.sheet))) });
    });
    setCurrent(open);
    requestAnimationFrame(() => requestAnimationFrame(() => goTo(open))); // once it's there
  };
  const complete = keepsEveryPage(present.sheets, info.pages);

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
  useEffect(
    () =>
      registerFonts(() => {
        setFonts((now) => now + 1);
        setState((now) => learn(now, new Map())); // rows can break elsewhere now
      }),
    [setState],
  );

  const warning =
    waits === undefined && shown.spreads.on.get(selected?.sheet ?? 0)?.pushes.some(({ item, short }) => item?.id === selected?.id && short) ? "This page has no more room, so the text below can't move further down. Some words may cover others."
    : selected?.kind === "text" && selected.line && selected.text && layOut(selected, Infinity).replaced ? "The PDF's own font doesn't have all these letters, so those words use a similar one."
    : selected?.kind === "shape" && selected.fill && !annotating ? "A shape covers what's under it, but doesn't remove it from the file."
    : selected ? undefined : unchangeable;

  const typed = typing && selected?.kind === "text" ? selected : undefined;
  const writer = typed && sheets.find((one) => itemsOn(one).some(({ id }) => id === typed.id));
  useEffect(() => {
    if (typed) comeCloser(typed);
  }, [typed?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- Images ----

  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((url) => URL.revokeObjectURL(url)), []);
  /** Puts something new in the middle of what's on the screen. */
  function placed(w: number, h: number) {
    const [width, height] = turned(sheet.size, sheet.turn);
    const view = scroller.current!.getBoundingClientRect();
    const page = scroller.current!.querySelector(`[data-sheet="${sheet.id}"]`)!.getBoundingClientRect();
    const middle = ([low, high]: number[], [from, to]: number[], size: number, whole: number) => Math.min(whole - size, Math.max(0, (Math.max(low, from) + Math.min(high, to)) / 2 / zoom - from / zoom - size / 2));
    return { id: on.nextId(), sheet: sheet.id, turn: sheet.turn, x: middle([view.left, view.right], [page.left, page.right], w, width), y: middle([view.top, view.bottom], [page.top, page.bottom], h, height) };
  }
  async function openImage(image: File) {
    const url = URL.createObjectURL(image);
    urls.current.push(url);
    const picture = new Image();
    picture.src = url;
    const fits = ["image/jpeg", "image/png"].includes(image.type) && (await picture.decode().then(() => picture.naturalWidth > 0, () => false));
    if (!fits) return toast(`${image.name} isn't a JPG or PNG picture that can be opened.`, "error");
    return { file: image, url, sized: (scale: number) => ({ w: picture.naturalWidth * scale, h: picture.naturalHeight * scale }), scaleFor: (w: number, h: number) => Math.min(w / picture.naturalWidth, h / picture.naturalHeight) };
  }
  /** `share` is the most it takes of the page's width and height. */
  async function addImage(image?: File, share = [0.6, 0.6]) {
    const opened = image && (await openImage(image));
    if (!opened) return;
    const { file, url, sized, scaleFor } = opened;
    const [width, height] = turned(sheet.size, sheet.turn);
    const size = sized(Math.min(0.75, scaleFor(width * share[0], height * share[1])));
    on.add({ ...placed(size.w, size.h), kind: "image", file, url, ...size }, "select");
    return url;
  }
  const replacing = useRef(false);
  /** The new picture goes in the middle of where the old one was. */
  async function replaceImage(image?: File) {
    const opened = image && (await openImage(image));
    if (!opened || selected?.kind !== "image") return;
    const { x, y, w, h } = selected;
    const size = opened.sized(opened.scaleFor(w, h));
    on.change({ ...selected, file: opened.file, url: opened.url, ...size, x: x + (w - size.w) / 2, y: y + (h - size.h) / 2 });
  }
  const pickImage = (instead: boolean) => {
    replacing.current = instead;
    picker.current?.click();
  };

  // ---- Signing ----

  const [making, setMaking] = useState<Hand>();
  const [hands, setHands] = useState<Partial<Record<Hand, { file: File; url: string }>>>({});
  async function sign(kind: Hand, picture: File) {
    setMaking(undefined);
    const url = await addImage(picture, kind === "initials" ? [0.12, 0.05] : [0.3, 0.08]);
    if (url) setHands((now) => ({ ...now, [kind]: { file: picture, url } }));
  }
  const pickTool = (one: ReturnType<typeof toolsFor>[number]["tool"]) => {
    if (one === "image") pickImage(false);
    else if (one === "signature" || one === "initials") setMaking(one);
    else if (one === "date") {
      const { size } = looks.text;
      on.add({ ...looks.text, ...placed(size * 8, size * 1.35), kind: "text", text: new Date().toLocaleDateString(LOCALE ?? "en-GB", { day: "numeric", month: "long", year: "numeric" }) }, "select");
    } else choose(one);
  };
  /** At the same place on each page, or as near to it as a smaller page allows. */
  const onEveryPage = () => {
    if (!selected) return;
    const { w, h } = boundsOf(selected, Infinity);
    const copies = sheets.filter(({ id }) => id !== selected.sheet).map((one) => {
      const [width, height] = turned(one.size, one.turn);
      const { x, y } = selected as Extract<Item, { x: number }>;
      return { ...selected, id: on.nextId(), sheet: one.id, turn: one.turn, x: Math.max(0, Math.min(x, width - w)), y: Math.max(0, Math.min(y, height - h)) } as Item;
    });
    setState((now) => commit(now, { items: [...now.present.items, ...copies] }));
    toast(`It's now on all ${sheets.length} pages.`, "success");
  };

  // ---- The selected thing ----

  const order = (front: boolean) => setState((now) => {
    const item = selectedIn(now)!;
    const { present: draft } = now.pending ? changeItem(now, item) : now;
    const others = draft.items.filter(({ id }) => id !== item.id);
    return { ...commit(now, { ...draft, items: front ? [...others, item] : [item, ...others] }), pending: undefined };
  });

  const save = () => {
    let now = settle(state);
    setState(settle);
    void runner.run(async (options) => {
      await Promise.all(now.present.items.map((item) => item.kind === "text" && loadFonts(item)));
      now = learn(now, new Map());
      for (let page; (page = spread(now.present, now.bodies).waits) !== undefined; ) now = learn(now, await readOn(reader, now.bodies, page));
      const { blob, pages, leftovers } = await editPdf(file, { ...now.present, bodies: now.bodies }, annotating, options);
      return { outputs: [{ name: `${baseName(file.name)}-${signing ? "signed" : annotating ? "annotated" : "edited"}.pdf`, blob, detail: plural(pages, "page") }], note: signing ? SIGNED : leftovers ? LEFTOVERS : undefined };
    });
  };

  if (working) {
    return (
      <Panel>
        <JobView runner={runner} title={`Your ${signing ? "signed" : annotating ? "annotated" : "edited"} PDF is ready`} backLabel="Keep editing" onStartOver={onStartOver} />
      </Panel>
    );
  }
  return (
    <Stage
      stage={stage}
      label={`${signing ? "Signing" : "Editing"} ${file.name}`}
      title={file.name}
      lost="Your changes will be lost."
      onBackground={() => on.select()}
      onPaste={(event) => {
        const image = !annotating && !signing && [...event.clipboardData.files].find(({ type }) => type.startsWith("image/"));
        if (!image) return;
        event.preventDefault();
        void addImage(image);
      }}
      onDragOver={(event) => event.dataTransfer.types.includes("Files") && event.preventDefault()}
      onDrop={(event) => {
        if (!event.dataTransfer.files.length) return;
        event.preventDefault(); // or the browser would open the file, and everything here would be lost
        if (!annotating && !signing) void addImage(event.dataTransfer.files[0]);
      }}
      actions={
        <>
          <IconButton name="Undo" icon={Undo2} disabled={!past.length} onClick={() => setState(undo)} />
          <IconButton name="Redo" icon={Redo2} disabled={!future.length} onClick={() => setState(redo)} />
          <IconButton name="Search" icon={Search} aria-pressed={finding} onClick={() => (finding ? search.onClose() : setFinding(true))} />
          <IconButton name="Pages" icon={PanelLeft} aria-pressed={pagesOpen} className="lg:hidden" onClick={() => setPagesOpen(!pagesOpen)} />
          <Button onClick={save} disabled={!changed}>
            Save PDF
          </Button>
        </>
      }
      bar={
        <>
          <div className="flex flex-col-reverse sm:flex-col">
            <ToolButtons tools={toolsFor(annotating, signing)} tool={tool} onTool={pickTool} />
            <div className="flex border-line max-sm:border-b sm:border-t">
              <LookBar
                tool={tool}
                looks={looks}
                onLooks={setLooks}
                item={selected}
                group={chosen.length > 1 ? chosen : undefined}
                several={several}
                onSeveral={!signing && (tool === "edit" || (tool === "select" && present.items.length > 1)) ? () => setSeveral(!several) : undefined}
                onAlign={(side) => on.change(aligned(chosen.filter(({ kind }) => kind !== "mark"), sheets.find(({ id }) => id === chosen[0].sheet)!, side))}
                annotating={annotating}
                onItem={on.change}
                onDuplicate={duplicate}
                onDelete={remove}
                onOrder={order}
                onComment={() => setCommenting(true)}
                onReplace={signing || annotating ? undefined : () => pickImage(true)}
                onEveryPage={signing && sheets.length > 1 && selected?.kind !== "text" ? onEveryPage : undefined}
                hint={signing && tool === "select" ? (present.items.length ? "Drag it into place. Pull a corner to change its size." : "Go to the page to sign, then choose Signature.") : tool === "select" && !present.items.length ? (annotating ? "Choose a tool to start." : "Choose a tool to add something, or Edit PDF to change its words and pictures.") : undefined}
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
              void (replacing.current ? replaceImage : addImage)(event.target.files?.[0]);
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
            layersOn={layersOn}
            onGo={goTo}
            onMove={(from, to) => changeSheets(lasting(moveItem(sheets, from, to)), sheets[from].id)}
            onTurn={() => changeSheets(present.sheets.map((one) => (one.id === sheet.id ? { ...one, turn: (one.turn + 90) % 360 } : one)))}
            onAdd={() => {
              const id = nextId.current++;
              changeSheets(present.sheets.toSpliced(present.sheets.findIndex(({ id }) => id === (sheet.added ?? sheet.id)) + 1, 0, { id, page: null, turn: 0, size: turned(sheet.size, sheet.turn) }), id);
            }}
            onDelete={() => changeSheets(present.sheets.filter(({ id }) => id !== sheet.id), (sheets.slice(at + 1).find(({ added }) => added !== sheet.id) ?? sheets[at - 1]).id)}
            fixed={signing}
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
          {finding && <FindBar reader={reader} sheets={present.sheets} items={present.items} removed={present.removed} pictures={present.pictures} bodies={bodies} {...search} />}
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
          layers={layersOn(one)}
          reader={reader}
          zoom={zoom}
          tool={tool}
          looks={looks}
          selected={itemsOn(one).find(({ id }) => id === selected?.id)}
          group={chosen.length > 1 && itemsOn(one).some(({ id }) => chosen.some((item) => item.id === id)) ? chosen : undefined}
          several={several}
          typing={typing && itemsOn(one).some(({ id }) => id === selected?.id)}
          writes={typed && one === writer}
          opened={clicked}
          hits={hitsOn(one)}
          fonts={fonts}
          on={on}
        />
      ))}
      <Modal open={!!making} onClose={() => setMaking(undefined)} title={making === "initials" ? "Your initials" : "Your signature"}>
        {making && <SignatureForm key={making} kind={making} saved={hands[making]?.url} onSaved={() => void sign(making, hands[making]!.file)} onMade={(picture) => void sign(making, picture)} />}
      </Modal>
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
